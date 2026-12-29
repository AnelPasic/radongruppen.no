export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== 'www.radongruppen.no') return new Response(null, { status: 404 });
    url.protocol = 'https:';
    url.hostname = 'radongruppen.no';
    url.port = '';
    return Response.redirect(url.href, 301);
  },
};
