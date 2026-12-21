import { TvWatchView } from './TvWatchView';

export const metadata = {
  title: 'Watch TV',
  description: 'Watch a favorite channel in Prism.',
};

export default async function TvWatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TvWatchView id={id} />;
}
