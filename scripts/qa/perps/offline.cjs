// App setup installs node-fetch and a real WebSocket. Fail even if the app catches a network error.
const attempted = [];
function blocked() {
  attempted.push('network');
  throw new Error('Perps 离线用例禁止联网');
}
globalThis.fetch = globalThis.WebSocket = blocked;
const { Socket } = require('node:net');
const connect = Socket.prototype.connect;
Socket.prototype.connect = blocked;
afterAll(() => {
  Socket.prototype.connect = connect;
});
afterEach(() => {
  expect(attempted.splice(0)).toEqual([]);
});
