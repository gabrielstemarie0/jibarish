// Jibarish is a Daily Station original and is only played at thedailystation.com/jibarish/.
// The Daily Station passes requests through with an "x-daily-station: 1" header; anyone who
// opens this site's own address is sent to the Station instead.
const STATION = "https://thedailystation.com/jibarish";

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (request.headers.get("x-daily-station") === "1") return next();
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return next(); // local development
  return Response.redirect(STATION + url.pathname + url.search, 302);
}
