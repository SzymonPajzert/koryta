import { withoutTypedText } from "~~/shared/sentry";

// Nitro prints the whole address of a request that failed beside the error, and
// /api/search has what a reader typed in its address. Cut as it is printed, not
// in the request: the error page is drawn at that address, and the browser
// shows it.
export default defineNitroPlugin(() => {
  const print = console.error;
  console.error = (...args) =>
    print(...args.map((arg) => withoutTypedText("line", arg)));
});
