import Button from '../components/Button';
import { haptics } from '../components/haptics';

export default function Home() {
  return <Button onPress={haptics} />;
}
