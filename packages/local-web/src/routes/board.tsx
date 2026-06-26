import { createFileRoute } from '@tanstack/react-router';
import { LocalBoardPage } from '@/pages/board/LocalBoardPage';

export const Route = createFileRoute('/board')({
  component: LocalBoardPage,
});
