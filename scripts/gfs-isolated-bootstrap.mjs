export default {
  fetch() {
    return new Response("Isolated candidate inactive", { status: 503 });
  }
};
