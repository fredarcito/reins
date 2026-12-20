import { slugify } from '../../lib/slugify';

export default function BlogPage() {
  return <a href={`/blog/${slugify('Hello World')}`}>Hello World</a>;
}
