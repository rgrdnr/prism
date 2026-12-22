import { TvNowView } from './TvNowView';

export const metadata = {
  title: 'Live TV',
  description: "What's on now across the TVNow lineup, with a guide, played right in Prism.",
};

export default function TvPage() {
  return <TvNowView />;
}
