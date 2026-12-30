const APK_DOWNLOAD_URL = "https://charming-donkey-521.convex.cloud/api/storage/05490df1-8759-425f-a09e-94cea5ef8aec";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/Townaija.apk" || url.pathname.toLowerCase() === "/townaija.apk") {
      return Response.redirect(APK_DOWNLOAD_URL, 302);
    }
    return env.ASSETS.fetch(request);
  },
};
