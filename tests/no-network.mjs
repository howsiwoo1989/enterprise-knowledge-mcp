// Fail closed in the actual stdio server child used by integration tests.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { syncBuiltinESMExports } from 'node:module';
const deny = () => { process.stderr.write('NETWORK_DENIED\n'); throw new Error('Network is disabled in this test process'); };
globalThis.fetch = deny;
http.request = http.get = https.request = https.get = deny;
net.connect = net.createConnection = tls.connect = deny;
syncBuiltinESMExports();
