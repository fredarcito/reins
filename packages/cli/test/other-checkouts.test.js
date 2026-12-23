// A checkout of another branch inside the repo (Claude Code makes a git worktree in .claude/worktrees/ for each agent that
// works apart, and some teams keep theirs in worktrees/) is not code of this one: every command answers as if it were not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { otherCheckoutsInside } from '../src/context.js';
import { changedFiles, dirtyFiles, listRepoFiles } from '../src/project.js';
import { cli, git, tempDir } from './helpers.js';

const plan = (adapter, upper, lower) => `version: 1\nadapters: [${adapter}]\nlayers:\n  - { name: upper, paths: ["**/${upper}/**"] }\n  - { name: lower, paths: ["**/${lower}/**"] }\n`;
/** Per language: a repo with a cycle, and what an agent leaves half done in its worktree: it breaks a layer and names files that don't exist. */
const LANGUAGES = {
  js: {
    files: {
      'package.json': { name: 'app', type: 'module' },
      'jsconfig.json': { compilerOptions: { paths: { '@/*': ['./src/*'] } } }, // from a worktree too, `@/` leads to this checkout
      'src/ui/Page.js': "import './Menu.js';\nimport '@/data/rows.js';\n",
      'src/ui/Menu.js': "import './Page.js';\n",
      'src/data/rows.js': 'export const rows = [];\n',
      'src/legacy/old.js': "import './gone.js';\n",
      '.reins/architecture.yml': `${plan('js', 'ui', 'data')}ignore: ["src/legacy/**"]\n`,
    },
    shared: 'src/data/rows.js',
    broken: "import '../ui/Page.js';\nexport const rows = [];\n",
    draft: "import './gone.js';\n",
  },
  rust: {
    files: {
      'Cargo.toml': '[package]\nname = "app"\nedition = "2021"\n',
      'src/lib.rs': 'pub mod ui;\npub mod data;\n',
      'src/ui/mod.rs': 'pub mod page;\npub mod menu;\n',
      'src/ui/page.rs': 'use crate::ui::menu;\nuse crate::data::rows;\n',
      'src/ui/menu.rs': 'use crate::ui::page;\n',
      'src/data/mod.rs': 'pub mod rows;\n',
      'src/data/rows.rs': '',
      '.reins/architecture.yml': plan('rust', 'ui', 'data'),
    },
    shared: 'src/data/rows.rs',
    broken: 'mod gone;\nuse crate::ui::page;\n',
    draft: '',
  },
  rails: {
    files: {
      Gemfile: "gem 'rails'\n",
      'config/application.rb': 'module Shop\n  class Application < Rails::Application\n  end\nend\n',
      'app/services/signup.rb': 'class Signup\n  def call\n    Mailing.new\n    User.new\n  end\nend\n',
      'app/services/mailing.rb': 'class Mailing\n  def call\n    Signup.new\n  end\nend\n',
      'app/models/user.rb': 'class User\n  def name\n    1\n  end\nend\n',
      '.reins/architecture.yml': plan('rails', 'services', 'models'),
    },
    shared: 'app/models/user.rb',
    broken: 'class User\n  def name\n    Signup.new\n  end\nend\n',
    draft: 'class Draft <\n',
  },
};

const write = (dir, file, text) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};

async function repoWith({ files }, more = {}) {
  const dir = tempDir({ '.gitignore': 'node_modules\n', ...files, ...more });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  assert.equal((await cli(dir, ['check', '--update-baseline'])).code, 0);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}

/** What an agent has in its own checkout: another branch, with a file it changed and one that nobody added to git. */
function agentIn(dir, folder, { shared, broken, draft }) {
  git(dir, 'worktree', 'add', '-q', '-b', `agent-${folder.replace(/\W/g, '-')}`, folder);
  write(dir, `${folder}/${shared}`, broken);
  write(dir, `${folder}/${path.dirname(shared)}/draft${path.extname(shared)}`, draft);
}

for (const [language, repo] of Object.entries(LANGUAGES)) {
  test(`${language}: every command answers the same with an agent's worktree inside the repo`, async () => {
    const dir = await repoWith(repo);
    write(dir, 'notes.md', 'one more file\n');
    git(dir, 'add', 'notes.md');
    const triage = ['triage', 'the rows', '--files', repo.shared];
    const readTheGraph = [['check', '--json'], ['check', '--staged', '--json'], ['impact', repo.shared]];
    const readFilesOrGit = [['check', '--coverage'], ['impact', 'src'], ['scope', repo.shared], ['scope', '.'], ['review'], ['review', '--map'], ['resume'], ['doctor'], ['notes', 'stale'], ['triage', 'the rows'], triage];
    const commands = language === 'js' ? [...readTheGraph, ...readFilesOrGit] : readTheGraph;
    const answers = async () => {
      const found = {};
      for (const args of commands) found[args.join(' ')] = await cli(dir, args);
      return found;
    };
    await cli(dir, triage); // it starts a task, and `resume` names it from then on
    const alone = await answers();
    const baseline = readFileSync(path.join(dir, '.reins/baseline.json'), 'utf8');
    assert.deepEqual([alone['check --json'].code, JSON.parse(baseline).violations.map(({ rule }) => rule)], [0, ['no-cycles']], 'a cycle, and it is frozen');
    assert.deepEqual(JSON.parse(alone['check --json'].stdout).warnings, [], 'what the plan leaves out is left out too');

    for (const folder of ['.claude/worktrees/agent', 'worktrees/feat(ui)', 'checkouts/a b']) agentIn(dir, folder, repo);
    const accompanied = await answers();
    for (const [command, answer] of Object.entries(alone)) assert.deepEqual(accompanied[command], answer, command);
    assert.equal((await cli(dir, ['check', '--update-baseline'])).code, 0);
    assert.equal(readFileSync(path.join(dir, '.reins/baseline.json'), 'utf8'), baseline, 'nothing of theirs is frozen');

    const inTheirs = await cli(path.join(dir, '.claude/worktrees/agent'), ['check', '--json']);
    assert.equal(inTheirs.code, 1, 'in its own checkout, their work is what is checked');
    assert.ok(JSON.parse(inTheirs.stdout).violations.some(({ rule, from }) => rule === 'layer-direction' && from === repo.shared));
  });
}

test('check --staged in a copy: the other checkout is not in it, whether git ignores its folder or not', async () => {
  for (const ignored of ['', '.claude/worktrees/\n', '.claude/\n']) {
    const dir = await repoWith(LANGUAGES.js, { '.gitignore': `node_modules\n${ignored}` });
    agentIn(dir, '.claude/worktrees/agent', LANGUAGES.js);
    write(dir, 'src/data/more.js', '');
    git(dir, 'add', 'src');
    write(dir, 'src/data/more.js', LANGUAGES.js.broken); // different on disk, so what is staged is read in a copy
    const { code, stdout } = await cli(dir, ['check', '--staged']);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /as they are staged/);
    assert.doesNotMatch(stdout, /worktrees|could not be resolved/);
  }
});

test('the folder of a worktree is a name, not a pattern: one of this checkout with a similar name is still checked', async () => {
  const cycle = (folder) => ({ [`${folder}/a.js`]: "import './b.js';\n", [`${folder}/b.js`]: "import './a.js';\n" });
  for (const [theirs, ours] of [['work/feat*', 'work/feat-real'], ['work/feat?', 'work/feat-real'], ['work/feat{1,2}', 'work/feat1'], ['work/feat[1]', 'work/feat1']]) {
    const dir = await repoWith(LANGUAGES.js);
    agentIn(dir, theirs, LANGUAGES.js);
    for (const [file, text] of Object.entries(cycle(ours))) write(dir, file, text);
    const found = JSON.parse((await cli(dir, ['check', '--json'])).stdout).violations.filter(({ status }) => status === 'new').map(({ from }) => path.dirname(from));
    assert.deepEqual([...new Set(found)], [ours], theirs);
  }
});

test('init: the plan it drafts has nothing of the other checkout', async () => {
  const { '.reins/architecture.yml': written, ...files } = LANGUAGES.js.files;
  const drafted = [];
  for (const folder of [null, 'worktrees/agent']) {
    const dir = tempDir(files);
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init', '--allow-empty');
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'files');
    if (folder) agentIn(dir, folder, LANGUAGES.js);
    const { code, stdout } = await cli(dir, ['init']);
    assert.equal(code, 0);
    drafted.push([stdout, ...['architecture.yml', 'baseline.json', 'init-report.md'].map((file) => readFileSync(path.join(dir, '.reins', file), 'utf8'))]);
  }
  assert.deepEqual(drafted[1], drafted[0]);
});

test('the folder of another checkout is no file of the repo, changed or not', async () => {
  const dir = await repoWith(LANGUAGES.js);
  const files = () => ({ all: listRepoFiles(dir), dirty: dirtyFiles(dir), changed: changedFiles(dir) });
  write(dir, 'draft/one.md', '');
  const alone = files();
  assert.deepEqual([alone.dirty, alone.changed], [['draft/one.md'], ['draft/one.md']]);
  agentIn(dir, 'worktrees/agent', LANGUAGES.js);
  assert.match(git(dir, 'status', '--porcelain', '--untracked-files=all'), /^\?\? worktrees\/agent\/$/m, 'git lists it as a folder');
  assert.deepEqual(files(), alone);
});

test('a path in another checkout is refused, never answered as if nobody imported it', async () => {
  const dir = realpathSync(await repoWith(LANGUAGES.js));
  const file = LANGUAGES.js.shared;
  const inside = path.join(dir, '.claude/worktrees/agent');
  const beside = `${dir}-beside`;
  agentIn(dir, '.claude/worktrees/agent', LANGUAGES.js);
  git(dir, 'worktree', 'add', '-q', '-b', 'beside', beside);
  const commandsWith = (given) => [['impact', given], ['scope', given], ['notes', given], ['notes', 'new', given], ['check', '--files', `${file},${given}`], ['triage', 'the rows', '--files', given]];
  const cases = [
    [dir, `.claude/worktrees/agent/${file}`, '.claude/worktrees/agent'],
    [dir, '.claude/worktrees/agent', '.claude/worktrees/agent'],
    [path.join(dir, 'src'), path.join(beside, file), `../../${path.basename(beside)}`],
    [inside, path.join(dir, file), '../../..'],
  ];
  for (const [cwd, given, where] of cases) {
    for (const args of commandsWith(given)) {
      const { code, stdout, stderr } = await cli(cwd, args);
      assert.deepEqual([code, stdout, stderr], [2, '', `"${given}" is in another checkout of this repo. Run the command from that one: ${where}\n`], args.join(' '));
    }
  }
  const link = `${dir}-link`;
  symlinkSync(inside, link, 'junction');
  assert.doesNotMatch((await cli(inside, ['impact', path.join(link, file)])).stderr, /another checkout/, 'the same one, through a link');
  for (const args of commandsWith(file).filter(([, second]) => second !== 'new')) assert.equal((await cli(inside, args)).code, args[0] === 'check' ? 1 : 0, `in its own checkout: ${args.join(' ')}`);
});

test('otherCheckoutsInside: only the worktrees that are inside, from whichever checkout it is asked', () => {
  assert.deepEqual(otherCheckoutsInside(realpathSync(tempDir())), [], 'no git repo');
  const dir = realpathSync(tempDir({ 'main/a.js': '' }));
  const main = path.join(dir, 'main');
  git(main, 'init', '-q', '-b', 'main');
  git(main, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init', '--allow-empty');
  assert.deepEqual(otherCheckoutsInside(main), []);
  for (const folder of ['../main-next', '..next', '.claude/worktrees/one', '.claude/worktrees/one/nested']) git(main, 'worktree', 'add', '-q', '-b', folder.replace(/\W/g, 'x'), folder);
  assert.deepEqual(otherCheckoutsInside(main).sort(), ['..next/**', '.claude/worktrees/one/**', '.claude/worktrees/one/nested/**']);
  assert.deepEqual(otherCheckoutsInside(path.join(main, '.claude/worktrees/one')), ['nested/**']);
  assert.deepEqual(otherCheckoutsInside(path.join(dir, 'main-next')), []);

  rmSync(path.join(main, '..next'), { recursive: true }); // removed by hand: git keeps it in the list until it prunes
  write(main, '..next/code.js', '');
  assert.ok(git(main, 'worktree', 'list').includes('/..next '));
  assert.ok(!otherCheckoutsInside(main).includes('..next/**'), 'a folder with that name is code of this checkout now');
});
