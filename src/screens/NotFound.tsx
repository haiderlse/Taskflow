import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LINK } from '../components/ui';

export default function NotFound() {
  return (
    <ScreenShell title="Nothing here">
      <Link to="/" className={LINK}>
        Back to Today
      </Link>
    </ScreenShell>
  );
}
