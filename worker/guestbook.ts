import { handleComments, type CommentsSettings } from './comments';

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/comments') return handleComments(request, env);
    if (path.startsWith('/api/')) return new Response(null, { status: 404 });
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<CommentsSettings & { ASSETS: Fetcher }>;
