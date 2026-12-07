import { Link } from 'react-router-dom';
import { PageHeader } from '../components/Ui';

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">The page you are looking for does not exist.</PageHeader>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10"><Link to="/" className="btn btn-primary">Back to Home</Link></div>
    </>
  );
}
