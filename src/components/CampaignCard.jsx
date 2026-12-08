import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import AssetImage from './AssetImage';

export default function CampaignCard({ number, title, description, to, button, image, imageAlt, placeholder, aspect, Icon, testId, media, badge }) {
  return (
    <article data-testid={testId} className="card group flex flex-col overflow-hidden transition hover:-translate-y-1 hover:shadow-xl focus-within:ring-2 focus-within:ring-turq/50">
      <div className="relative bg-sky/60 p-4">
        <span className="absolute left-4 top-4 z-10 chip bg-ocean text-white">{number}</span>
        {badge && <span className="absolute right-4 top-4 z-10">{badge}</span>}
        {media || <AssetImage src={image} alt={imageAlt} placeholder={placeholder} aspect={aspect} />}
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <h3 className="flex items-center gap-2 font-display text-xl font-semibold text-ink">
          {Icon && <Icon className="h-5 w-5 text-sea" aria-hidden="true" />} {title}
        </h3>
        <p className="mt-2 flex-1 text-ink/75 leading-relaxed">{description}</p>
        <Link to={to} className="btn btn-primary mt-5 w-full">
          {button} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
