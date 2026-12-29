'use strict';

const MAX_HEADER = 8192;
const MAX_BODY = 1024 * 1024;
const MAX_DOCS = 100;
const MAX_OUTPUT = 2 * MAX_BODY;
const decoder = new TextDecoder('utf-8', { fatal: true });

function serve({ hover, definition, diagnostics }, { input = process.stdin, output = process.stdout } = {}) {
  if (typeof hover !== 'function') throw new TypeError('hover must be a function');
  for (const [name, handler] of Object.entries({definition, diagnostics})) {
    if (handler !== undefined && typeof handler !== 'function') throw new TypeError(name + ' must be a function');
  }

  return new Promise((resolve) => {
    const docs = new Map();
    let pending = Buffer.alloc(0);
    let bodyLength = null;
    let initialized = false;
    let shutdown = false;
    let closing = null;
    let finished = false;
    let outputBytes = 0;

    function finish(code) {
      if (finished) return;
      finished = true;
      closing = code;
      input.pause();
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      input.removeListener('error', onError);
      output.removeListener('error', onError);
      output.removeListener('close', onError);
      docs.clear();
      pending = Buffer.alloc(0);
      resolve(code);
    }

    function close(code) {
      if (closing !== null) return;
      closing = code;
      if (outputBytes === 0) finish(code);
    }

    function write(message) {
      if (closing !== null) return;
      const body = Buffer.from(JSON.stringify(message), 'utf8');
      const frame = Buffer.concat([
        Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body
      ]);
      if (outputBytes + frame.length > MAX_OUTPUT) {
        close(1);
        return;
      }
      outputBytes += frame.length;
      try {
        output.write(frame, (err) => {
          outputBytes -= frame.length;
          if (err) {
            // Writable reports the error to the callback before emitting 'error'.
            closing = 1;
            setImmediate(() => finish(1));
          }
          else if (closing !== null && outputBytes === 0) finish(closing);
        });
      } catch (_) {
        outputBytes -= frame.length;
        finish(1);
      }
    }

    function send(id, result, error) {
      const message = {jsonrpc: '2.0', id};
      if (error) message.error = {code: error[0], message: error[1]};
      else message.result = result;
      write(message);
    }

    function validPosition(position, lines) {
      return position && Number.isSafeInteger(position.line) && Number.isSafeInteger(position.character) &&
        position.line >= 0 && position.line < lines.length &&
        position.character >= 0 && position.character <= lines[position.line].length;
    }

    function validRange(range, lines) {
      return range && validPosition(range.start, lines) && validPosition(range.end, lines) &&
        (range.start.line < range.end.line ||
         range.start.line === range.end.line && range.start.character <= range.end.character);
    }

    function publish(uri, document) {
      if (!diagnostics) return;
      let entries = [];
      if (document) {
        try {
          const supplied = diagnostics(document.text);
          const lines = document.text.split(/\r\n|\n|\r/);
          if (!Array.isArray(supplied) || supplied.length > 100) throw new TypeError('Invalid diagnostic list');
          entries = supplied.map(entry => {
            if (!validRange(entry?.range, lines) || typeof entry.message !== 'string' ||
                entry.message.length === 0 || entry.message.length > 512) throw new TypeError('Invalid diagnostic');
            return {range: {start: {line: entry.range.start.line, character: entry.range.start.character},
              end: {line: entry.range.end.line, character: entry.range.end.character}},
              message: entry.message, severity: 1};
          });
        } catch {
          write({jsonrpc:'2.0', method:'window/logMessage', params:{type:1, message:'Diagnostics handler failed.'}});
        }
      }
      write({jsonrpc: '2.0', method: 'textDocument/publishDiagnostics',
        params: {uri, ...(document ? {version: document.version} : {}), diagnostics: entries}});
    }

    function badFrame() {
      send(null, null, [-32700, 'Parse error']);
      close(1);
    }

    function validVersion(value) {
      return Number.isSafeInteger(value);
    }

    function handle(message) {
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        send(null, null, [-32600, 'Invalid Request']);
        return;
      }
      const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
      const id = message.id;
      if (message.jsonrpc !== '2.0' || typeof message.method !== 'string' ||
          (hasId && id !== null && typeof id !== 'string' &&
           !(typeof id === 'number' && Number.isFinite(id)))) {
        send(null, null, [-32600, 'Invalid Request']);
        return;
      }
      const method = message.method;
      const params = message.params;
      if (method === 'exit' && !hasId) {
        close(shutdown ? 0 : 1);
        return;
      }
      if (!hasId && (method === 'initialize' || method === 'shutdown' ||
                     method === 'textDocument/hover' || method === 'textDocument/definition')) return;
      if (!initialized && method !== 'initialize') {
        if (hasId) send(id, null, [-32002, 'Server not initialized']);
        return;
      }
      if (method === 'initialize' && hasId) {
        if (initialized) send(id, null, [-32600, 'Already initialized']);
        else {
          initialized = true;
          send(id, { capabilities: {
            hoverProvider: true,
            ...(definition ? {definitionProvider: true} : {}),
            textDocumentSync: { openClose: true, change: 1 }
          } });
        }
        return;
      }
      if (shutdown) {
        if (hasId) send(id, null, [-32600, 'Server has shut down']);
        return;
      }
      if (method === 'shutdown' && hasId) {
        shutdown = true;
        send(id, null);
        return;
      }
      if (method === 'initialized' && !hasId) return;
      if (method === 'textDocument/didOpen' && !hasId) {
        const d = params && params.textDocument;
        if (d && typeof d.uri === 'string' && d.uri.length > 0 &&
            typeof d.text === 'string' && validVersion(d.version) &&
            !docs.has(d.uri) && docs.size < MAX_DOCS) {
          const document = {text: d.text, version: d.version};
          docs.set(d.uri, document);
          publish(d.uri, document);
        }
        return;
      }
      if (method === 'textDocument/didChange' && !hasId) {
        const d = params && params.textDocument;
        const changes = params && params.contentChanges;
        const current = d && docs.get(d.uri);
        if (current && validVersion(d.version) && d.version > current.version &&
            Array.isArray(changes) && changes.length === 1 &&
            changes[0] && typeof changes[0].text === 'string' &&
            !Object.prototype.hasOwnProperty.call(changes[0], 'range') &&
            !Object.prototype.hasOwnProperty.call(changes[0], 'rangeLength')) {
          const document = {text: changes[0].text, version: d.version};
          docs.set(d.uri, document);
          publish(d.uri, document);
        }
        return;
      }
      if (method === 'textDocument/didClose' && !hasId) {
        const d = params && params.textDocument;
        if (d && typeof d.uri === 'string' && docs.delete(d.uri)) publish(d.uri);
        return;
      }
      if (method === 'textDocument/definition' && hasId && definition) {
        const uri = params?.textDocument?.uri;
        const position = params?.position;
        if (typeof uri !== 'string' || !uri || !position) {
          send(id, null, [-32602, 'Invalid params']);
          return;
        }
        const doc = docs.get(uri);
        if (!doc) {
          send(id, null);
          return;
        }
        const lines = doc.text.split(/\r\n|\n|\r/);
        if (!validPosition(position, lines)) {
          send(id, null, [-32602, 'Invalid params']);
          return;
        }
        try {
          const range = definition(doc.text, position.line, position.character);
          if (range == null) send(id, null);
          else if (validRange(range, lines)) send(id, {uri, range: {
            start: {line: range.start.line, character: range.start.character},
            end: {line: range.end.line, character: range.end.character},
          }});
          else throw new TypeError('Invalid definition range');
        } catch {
          send(id, null, [-32603, 'Internal error']);
        }
        return;
      }
      if (method === 'textDocument/hover' && hasId) {
        const d = params && params.textDocument;
        const p = params && params.position;
        if (!d || typeof d.uri !== 'string' || !d.uri || !p ||
            !Number.isSafeInteger(p.line) || p.line < 0 ||
            !Number.isSafeInteger(p.character) || p.character < 0) {
          send(id, null, [-32602, 'Invalid params']);
          return;
        }
        const doc = docs.get(d.uri);
        if (!doc) {
          send(id, null);
          return;
        }
        const lines = doc.text.split(/\r\n|\n|\r/);
        const line = lines[p.line];
        if (line === undefined || p.character > line.length) {
          send(id, null, [-32602, 'Invalid params']);
          return;
        }
        try {
          const value = hover(line, p.character);
          if (typeof value !== 'string') throw new TypeError('Invalid hover result');
          send(id, value ? { contents: { kind: 'plaintext', value } } : null);
        } catch (_) {
          send(id, null, [-32603, 'Internal error']);
        }
        return;
      }
      if (hasId) send(id, null, [-32601, 'Method not found']);
    }

    function onData(chunk) {
      if (closing !== null) return;
      try {
        if (!Buffer.isBuffer(chunk)) chunk = Buffer.from(chunk);
        for (let offset = 0; offset < chunk.length && closing === null;) {
          const end = Math.min(offset + 65536, chunk.length);
          pending = Buffer.concat([pending, chunk.subarray(offset, end)]);
          offset = end;
          while (closing === null) {
            if (bodyLength === null) {
              const endHeader = pending.indexOf('\r\n\r\n');
              if (endHeader < 0) {
                if (pending.length > MAX_HEADER + 4) badFrame();
                break;
              }
              if (endHeader > MAX_HEADER) { badFrame(); break; }
              const lines = pending.subarray(0, endHeader).toString('latin1').split('\r\n');
              let length = null;
              for (const line of lines) {
                const match = /^([A-Za-z][A-Za-z0-9-]*):[ \t]*([\x20-\x7e]*)$/.exec(line);
                if (!match) { badFrame(); break; }
                if (match[1].toLowerCase() === 'content-length') {
                  if (length !== null || !/^(0|[1-9][0-9]*)$/.test(match[2])) {
                    badFrame(); break;
                  }
                  length = Number(match[2]);
                }
              }
              if (closing !== null) break;
              if (length === null || length > MAX_BODY) { badFrame(); break; }
              pending = pending.subarray(endHeader + 4);
              bodyLength = length;
            }
            if (pending.length < bodyLength) break;
            const body = pending.subarray(0, bodyLength);
            pending = pending.subarray(bodyLength);
            bodyLength = null;
            try { handle(JSON.parse(decoder.decode(body))); }
            catch (_) { send(null, null, [-32700, 'Parse error']); }
          }
        }
      } catch (_) {
        close(1);
      }
    }

    function onEnd() { close(1); }
    function onError() { finish(1); }
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('close', onEnd);
    input.on('error', onError);
    output.on('error', onError);
    output.on('close', onError);
    if (input.readableEnded || input.destroyed || output.destroyed) finish(1);
  });
}

module.exports = { serve };
