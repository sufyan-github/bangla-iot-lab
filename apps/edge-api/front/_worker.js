// The lab at its own address (D-159). The address's domain is in another
// Cloudflare account than the lab, which a Worker cannot be given but a Pages
// site can. This site serves the same built pages, free, and passes the
// server's addresses and the lab office to the lab's Worker. _routes.json lets
// nothing else reach this code.
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    const forLab = pathname.startsWith('/v1/') || /^\/admin(\/|$)/.test(pathname);
    return forLab ? env.LAB.fetch(request) : env.ASSETS.fetch(request);
  },
};
