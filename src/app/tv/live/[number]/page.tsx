import { TvLiveView } from './TvLiveView';

export const metadata = {
  title: 'Live TV',
};

export default async function TvLivePage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return <TvLiveView number={Number(number)} />;
}
