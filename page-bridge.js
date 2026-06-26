(() => {
  const root = document.documentElement;
  if (!root || root.dataset.appzConsoleBridge === "true") {
    return;
  }

  root.dataset.appzConsoleBridge = "true";
  const eventName = "appz-console-helper:page-log";
  const maxPayloadLength = 4000;
  const wrappedFunctions = new WeakSet();
  const announcedFunctions = new WeakSet();
  const visitedObjects = new WeakSet();
  const observedObjects = new WeakSet();
  const observedProperties = new WeakMap();

  function safeClone(value) {
    if (value === null || typeof value === "number" || typeof value === "boolean") {
      return value;
    }

    if (typeof value === "string") {
      return value;
    }

    if (typeof value === "undefined") {
      return "undefined";
    }

    if (typeof value === "bigint") {
      return `${value.toString()}n`;
    }

    if (typeof value === "function") {
      return `[Function ${value.name || "anonymous"}]`;
    }

    if (value instanceof Error) {
      return {
        name: value.name,
        message: value.message,
        stack: value.stack || null,
      };
    }

    if (typeof Element !== "undefined" && value instanceof Element) {
      const idPart = value.id ? `#${value.id}` : "";
      return `<${value.tagName.toLowerCase()}${idPart}>`;
    }

    try {
      const seen = new WeakSet();

      return JSON.parse(
        JSON.stringify(value, (key, currentValue) => {
          if (typeof currentValue === "bigint") {
            return `${currentValue.toString()}n`;
          }

          if (typeof currentValue === "function") {
            return `[Function ${currentValue.name || "anonymous"}]`;
          }

          if (
            typeof Element !== "undefined" &&
            currentValue instanceof Element
          ) {
            const idPart = currentValue.id ? `#${currentValue.id}` : "";
            return `<${currentValue.tagName.toLowerCase()}${idPart}>`;
          }

          if (currentValue && typeof currentValue === "object") {
            if (seen.has(currentValue)) {
              return "[Circular]";
            }

            seen.add(currentValue);
          }

          return currentValue;
        })
      );
    } catch {
      return String(value);
    }
  }

  function serialize(value) {
    if (typeof value === "string") {
      return value;
    }

    try {
      return JSON.stringify(safeClone(value), null, 2);
    } catch {
      return String(value);
    }
  }

  function trimText(value) {
    const text = serialize(value);
    if (text.length <= maxPayloadLength) {
      return text;
    }

    return `${text.slice(0, maxPayloadLength)}... [truncated]`;
  }

  function normalizeArg(value) {
    if (typeof value === "string") {
      return {
        kind: "text",
        text: value,
      };
    }

    if (
      value === null ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return {
        kind: "json",
        value,
      };
    }

    if (typeof value === "undefined") {
      return {
        kind: "text",
        text: "undefined",
      };
    }

    if (typeof value === "bigint") {
      return {
        kind: "text",
        text: `${value.toString()}n`,
      };
    }

    if (typeof value === "function") {
      return {
        kind: "text",
        text: `[Function ${value.name || "anonymous"}]`,
      };
    }

    return {
      kind: "json",
      value: safeClone(value),
    };
  }

  function getFeatureName() {
    if (window.apz && typeof window.apz.childScr === "string" && window.apz.childScr) {
      return window.apz.childScr;
    }

    if (window.apz && typeof window.apz.scr === "string" && window.apz.scr) {
      return window.apz.scr;
    }

    const path = window.location.pathname.split("/").filter(Boolean);
    return path[path.length - 1] || "unknown";
  }

  function emit(type, args, source = "page") {
    window.dispatchEvent(
      new CustomEvent(eventName, {
        detail: {
          type,
          args: Array.from(args, normalizeArg),
          source,
        },
      })
    );
  }

  function emitApi(type, payload) {
    emit(
      type,
      [
        payload.phase,
        `feature=${payload.feature}`,
        `method=${payload.method}`,
        `url=${payload.url}`,
        `status=${payload.status}`,
        `duration=${payload.duration}ms`,
        `request=${payload.requestBody}`,
        `response=${payload.responseBody}`,
      ],
      "network"
    );
  }

  const originalConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };

  ["log", "info", "warn", "error"].forEach((type) => {
    console[type] = (...args) => {
      originalConsole[type](...args);
      emit(type, args);
    };
  });

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = async (...args) => {
      const startedAt = Date.now();
      const input = args[0];
      const init = args[1] || {};
      const method =
        (init.method || (input && input.method) || "GET").toUpperCase();
      const url =
        typeof input === "string"
          ? input
          : input && typeof input.url === "string"
            ? input.url
            : String(input);
      const feature = getFeatureName();
      const requestBody =
        "body" in init
          ? trimText(init.body)
          : input && "body" in input
            ? trimText(input.body)
            : "n/a";

      emitApi("info", {
        phase: "API REQUEST",
        feature,
        method,
        url,
        status: "pending",
        duration: 0,
        requestBody,
        responseBody: "pending",
      });

      try {
        const response = await originalFetch(...args);
        const clone = response.clone();
        let responseBody = "unavailable";

        try {
          responseBody = trimText(await clone.text());
        } catch (error) {
          responseBody = trimText(error);
        }

        emitApi(response.ok ? "info" : "error", {
          phase: "API RESPONSE",
          feature,
          method,
          url,
          status: response.status,
          duration: Date.now() - startedAt,
          requestBody,
          responseBody,
        });

        return response;
      } catch (error) {
        emitApi("error", {
          phase: "API RESPONSE",
          feature,
          method,
          url,
          status: "failed",
          duration: Date.now() - startedAt,
          requestBody,
          responseBody: trimText(error),
        });
        throw error;
      }
    };
  }

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__appzConsoleMeta = {
      method: String(method || "GET").toUpperCase(),
      url: String(url || ""),
      feature: getFeatureName(),
    };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__appzConsoleMeta || {
      method: "GET",
      url: "unknown",
      feature: getFeatureName(),
    };
    const startedAt = Date.now();
    const requestBody = trimText(body);

    emitApi("info", {
      phase: "API REQUEST",
      feature: meta.feature,
      method: meta.method,
      url: meta.url,
      status: "pending",
      duration: 0,
      requestBody,
      responseBody: "pending",
    });

    this.addEventListener(
      "loadend",
      () => {
        let responseBody = "unavailable";

        try {
          responseBody =
            this.responseType === "" || this.responseType === "text"
              ? trimText(this.responseText)
              : trimText(this.response);
        } catch (error) {
          responseBody = trimText(error);
        }

        emitApi(this.status >= 200 && this.status < 400 ? "info" : "error", {
          phase: "API RESPONSE",
          feature: meta.feature,
          method: meta.method,
          url: meta.url,
          status: this.status || "failed",
          duration: Date.now() - startedAt,
          requestBody,
          responseBody,
        });
      },
      { once: true }
    );

    return originalSend.call(this, body);
  };

  function wrapAppzFunction(target, key, fn, path) {
    if (wrappedFunctions.has(fn)) {
      return;
    }

    if (!announcedFunctions.has(fn)) {
      emit(
        "info",
        [
          "APPZ FUNCTION REGISTERED",
          `function=${path}`,
        ],
        "appz"
      );
      announcedFunctions.add(fn);
    }

    const wrapped = function(...args) {
      const argPayload =
        args.length === 1
          ? { argument: args[0] }
          : {
              arguments: args,
            };

      emit(
        "info",
        [
          "APPZ FUNCTION CALL",
          `function=${path}`,
          argPayload,
        ],
        "appz"
      );

      return fn.apply(this, args);
    };

    wrappedFunctions.add(fn);
    wrappedFunctions.add(wrapped);

    try {
      target[key] = wrapped;
    } catch {
      return;
    }
  }

  function getObservedPropertySet(target) {
    if (!observedProperties.has(target)) {
      observedProperties.set(target, new Set());
    }

    return observedProperties.get(target);
  }

  function isObjectLike(value) {
    return value !== null && (typeof value === "object" || typeof value === "function");
  }

  function shouldObservePrototype(prototype) {
    return Boolean(
      prototype &&
      prototype !== Object.prototype &&
      prototype !== Function.prototype &&
      prototype !== Array.prototype &&
      prototype !== RegExp.prototype &&
      prototype !== Date.prototype
    );
  }

  function observeProperty(target, key, path) {
    if (!isObjectLike(target)) {
      return;
    }

    const propertySet = getObservedPropertySet(target);
    if (propertySet.has(key)) {
      return;
    }

    propertySet.add(key);

    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(target, key);
    } catch {
      return;
    }

    if (!descriptor) {
      return;
    }

    if ("value" in descriptor) {
      let currentValue = descriptor.value;
      observeAppzTree(currentValue, path);

      if (typeof currentValue === "function") {
        wrapAppzFunction(target, key, currentValue, path);
        currentValue = target[key];
      }

      if (!descriptor.configurable || descriptor.writable === false) {
        return;
      }

      try {
        Object.defineProperty(target, key, {
          configurable: true,
          enumerable: descriptor.enumerable,
          get() {
            return currentValue;
          },
          set(nextValue) {
            currentValue = nextValue;

            if (typeof nextValue === "function") {
              wrapAppzFunction(target, key, nextValue, path);
              currentValue = target[key];
              observeAppzTree(currentValue, path);
              return;
            }

            observeAppzTree(nextValue, path);
          },
        });
      } catch {
        return;
      }

      return;
    }

    try {
      observeAppzTree(target[key], path);
    } catch {
      return;
    }

    if (!descriptor.configurable) {
      return;
    }

    const originalGet = descriptor.get;
    const originalSet = descriptor.set;

    try {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: descriptor.enumerable,
        get() {
          const value = originalGet ? originalGet.call(this) : undefined;
          observeAppzTree(value, path);
          return value;
        },
        set(nextValue) {
          if (originalSet) {
            originalSet.call(this, nextValue);
          }

          const value = originalGet ? originalGet.call(this) : nextValue;
          if (typeof value === "function") {
            wrapAppzFunction(target, key, value, path);
          }
          observeAppzTree(value, path);
        },
      });
    } catch {
      return;
    }
  }

  function observeOwnProperties(target, path) {
    let keys;
    try {
      keys = Object.getOwnPropertyNames(target);
    } catch {
      return;
    }

    keys.forEach((key) => {
      if (key === "length" || key === "name" || key === "arguments" || key === "caller") {
        return;
      }

      observeProperty(target, key, `${path}.${key}`);
    });
  }

  function observePrototype(target, path) {
    if (!isObjectLike(target)) {
      return;
    }

    let prototype;
    try {
      prototype = Object.getPrototypeOf(target);
    } catch {
      return;
    }

    if (!shouldObservePrototype(prototype)) {
      return;
    }

    observeAppzTree(prototype, `${path}.__proto__`);
  }

  function observeAppzTree(node, path) {
    if (!isObjectLike(node) || visitedObjects.has(node)) {
      return;
    }

    visitedObjects.add(node);
    observeOwnProperties(node, path);
    observePrototype(node, path);
    visitedObjects.delete(node);
  }

  function markObservedObject(target) {
    if (!isObjectLike(target) || observedObjects.has(target)) {
      return false;
    }

    observedObjects.add(target);
    return true;
  }

  function installPropertyHook(target, key, path) {
    observeProperty(target, key, path);
  }

  function installApzHooks() {
    let currentApz = window.apz;

    try {
      Object.defineProperty(window, "apz", {
        configurable: true,
        enumerable: true,
        get() {
          return currentApz;
        },
        set(nextValue) {
          currentApz = nextValue;
          if (!isObjectLike(currentApz)) {
            return;
          }

          installPropertyHook(currentApz, "app", "apz.app");
          observeAppzTree(currentApz, "apz");
        },
      });
    } catch {
      return;
    }

    if (isObjectLike(currentApz)) {
      installPropertyHook(currentApz, "app", "apz.app");
      observeAppzTree(currentApz, "apz");
    }
  }

  function startAppzFunctionWatcher() {
    window.setInterval(() => {
      if (!window.apz || !window.apz.app || typeof window.apz.app !== "object") {
        return;
      }

      if (markObservedObject(window.apz)) {
        installPropertyHook(window.apz, "app", "apz.app");
      }

      if (markObservedObject(window.apz.app)) {
        observeAppzTree(window.apz.app, "apz.app");
        return;
      }

      observeAppzTree(window.apz.app, "apz.app");
    }, 500);
  }

  window.addEventListener("error", (event) => {
    emit("error", [event.message, `${event.filename}:${event.lineno}`]);
  });

  window.addEventListener("unhandledrejection", (event) => {
    emit("error", ["Unhandled promise rejection", event.reason]);
  });

  installApzHooks();
  startAppzFunctionWatcher();
  emit("info", ["Appzillon page bridge attached"]);
})();
