// Only published media is delegated; all other requests remain Pages static assets.
export const onRequest=({request,env})=>env.MEDIA.fetch(request);
