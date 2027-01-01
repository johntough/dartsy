/*
 * Where the full-stack tests find the stack docker-compose.e2e.yaml starts, and the user pool settings it's built with.
 */
export const STACK = {
  appUrl: "http://localhost:3000/",
  matchEngine: "http://localhost:8080",
  fakeCognito: "http://localhost:9000",
  fakeSes: "http://localhost:9001",
  clientId: "e2estackclient",
};
