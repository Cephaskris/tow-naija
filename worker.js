const APK_DOWNLOAD_URL = "https://charming-donkey-521.convex.cloud/api/storage/bcf7eebc-6ea0-4e73-aab4-22c92517a8c7";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/Townaija.apk" || url.pathname.toLowerCase() === "/townaija.apk") {
      return Response.redirect(APK_DOWNLOAD_URL, 302);
    }
    return env.ASSETS.fetch(request);
  },
};
