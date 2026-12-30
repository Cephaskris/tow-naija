const APK_DOWNLOAD_URL = "https://charming-donkey-521.convex.cloud/api/storage/dc7ac973-b8e8-41f8-9740-06ff08e14f27";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/Townaija.apk" || url.pathname.toLowerCase() === "/townaija.apk") {
      return Response.redirect(APK_DOWNLOAD_URL, 302);
    }
    return env.ASSETS.fetch(request);
  },
};
