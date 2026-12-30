const APK_DOWNLOAD_URL = "https://charming-donkey-521.convex.cloud/api/storage/eaf8ba21-b366-4969-ac6e-5f0407ec1980";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/Townaija.apk" || url.pathname.toLowerCase() === "/townaija.apk") {
      return Response.redirect(APK_DOWNLOAD_URL, 302);
    }
    return env.ASSETS.fetch(request);
  },
};
