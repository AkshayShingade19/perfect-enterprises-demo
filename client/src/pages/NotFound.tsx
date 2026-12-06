import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Button, EmptyState } from '../components/ui';

export default function NotFound() {
  return (
    <div className="py-10">
      <EmptyState
        icon={<Compass size={24} />}
        title="Page not found"
        message="The page you’re looking for doesn’t exist or was moved."
        action={<Link to="/dashboard"><Button variant="primary"><ArrowLeft size={15} /> Back to dashboard</Button></Link>}
      />
    </div>
  );
}
