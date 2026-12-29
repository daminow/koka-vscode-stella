'use strict';

const START_TIMEOUT = 15_000;
const STOP_TIMEOUT = 3_000;

function createLanguageSession({bind, onState, recoveryDelay}, {HostError, createOwner, promiseOperation}) {
  let target;
  let active;
  let transition = Promise.resolve();
  let retryTimer;
  let attempts = 0;
  let closed = false;
  let generation = 0;

  function deadline(work, ms, expire) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        expire();
        reject(new HostError('SERVER_TIMEOUT', 'The language server did not respond in time.'));
      }, ms);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  function cancelRetry() {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  function enqueue(work) {
    const result = transition.then(work);
    transition = result.catch(() => {});
    return result;
  }

  function cleanup(session, action) {
    try { action(); } catch (error) { session.errors.push(error); }
  }

  function invalidate(session) {
    if (!session || session.owner.signal.aborted) return;
    cleanup(session, () => session.owner.dispose());
    if (!session.runningAt) cleanup(session, () => session.connection.terminate());
    cleanup(session, () => onState('stopped'));
  }

  async function stop() {
    const session = active;
    if (!session) return;
    active = undefined;
    invalidate(session);
    const {connection, errors} = session;
    const expire = () => cleanup(session, () => connection.terminate());
    try {
      await deadline(connection.stop(STOP_TIMEOUT - 250), STOP_TIMEOUT, expire);
    } catch {
      expire();
    }
    try {
      await deadline(connection.dispose(STOP_TIMEOUT), STOP_TIMEOUT, expire);
    } catch (error) {
      errors.push(error);
    }
    expire();
    try {
      await deadline(connection.waitForExit(), STOP_TIMEOUT, expire);
    } catch (error) {
      errors.push(error);
    }
    if (errors.length) throw new AggregateError(errors, 'Language session cleanup failed.');
  }

  function recover(session) {
    if (closed || active !== session || session.owner.signal.aborted) return;
    if (session.runningAt && Date.now() - session.runningAt > 30_000) attempts = 0;
    invalidate(session);
    const selected = target;
    const recovering = generation;
    const delay = recoveryDelay(attempts++);
    if (!Number.isInteger(delay) || delay < 0 || delay > 60_000) {
      enqueue(async () => {
        if (active === session) await stop();
      }).catch(() => {});
      onState('failed');
      return;
    }
    onState('recovering');
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      enqueue(async () => {
        if (active !== session || generation !== recovering || closed) return;
        await stop();
        if (generation === recovering && !closed) await start(selected);
      }).catch(() => {});
    }, delay);
  }

  async function start(selected) {
    if (closed || target !== selected || selected === undefined) return;
    const owner = createOwner();
    const session = {owner, target: selected, errors: []};
    let connection;
    try {
      connection = bind(selected, owner, () => recover(session));
    } catch (error) {
      owner.dispose();
      onState('failed');
      throw error;
    }
    session.connection = connection;
    session.value = connection.value;
    active = session;
    try {
      onState('starting');
      await deadline(connection.start(), START_TIMEOUT, () => cleanup(session, () => connection.terminate()));
      if (active !== session || owner.signal.aborted || closed) {
        throw new HostError('SERVER_STOPPED', 'The language server was stopped.');
      }
      session.runningAt = Date.now();
      onState('running');
      return session;
    } catch (error) {
      recover(session);
      throw error;
    }
  }

  function setTarget(selected, force = false) {
    if (closed) return Promise.reject(new HostError('RESOURCE_CLOSED', 'The language session is closed.'));
    if (!force && target === selected) return transition;
    target = selected;
    const requested = ++generation;
    attempts = 0;
    cancelRetry();
    invalidate(active);
    return enqueue(async () => {
      await stop();
      if (generation === requested) await start(selected);
    });
  }

  function current() {
    return active?.runningAt && !active.owner.signal.aborted ? active : undefined;
  }

  async function ready() {
    await transition;
    if (closed) throw new HostError('RESOURCE_CLOSED', 'The language session is closed.');
    const session = current();
    if (!session) throw new HostError('SERVER_UNAVAILABLE', 'The language server is unavailable.');
    return session;
  }

  function dispose() {
    if (closed) return transition;
    closed = true;
    generation += 1;
    target = undefined;
    cancelRetry();
    invalidate(active);
    return enqueue(stop);
  }

  return {
    current, ready, setTarget, dispose,
    startOperation(selected) {
      return promiseOperation(async () => {
        await setTarget(selected);
        return ready();
      }, (session) => session);
    },
    readyOperation() { return promiseOperation(ready, (session) => session); },
    stopOperation() { return promiseOperation(() => setTarget(undefined), () => undefined); },
    disposeOperation() { return promiseOperation(dispose, () => undefined); },
  };
}

module.exports = {createLanguageSession};
