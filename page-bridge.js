(() => {
  const root = document.documentElement;
  if (!root || root.dataset.appzConsoleBridge === "true") {
    return;
  }

  root.dataset.appzConsoleBridge = "true";
  const eventName = "appz-console-helper:page-log";
  const maxPayloadLength = 4000;

  function serialize(value) {
    if (typeof value === "string") {
      return value;
    }

    if (value instanceof Error) {
      return value.stack || value.message;
    }

    if (typeof value === "undefined") {
      return "undefined";
    }

    if (typeof value === "function") {
      return `[Function ${value.name || "anonymous"}]`;
    }

    try {
      const seen = new WeakSet();

      return JSON.stringify(
        value,
        (key, currentValue) => {
          if (typeof currentValue === "bigint") {
            return `${currentValue.toString()}n`;
          }

          if (typeof currentValue === "function") {
            return `[Function ${currentValue.name || "anonymous"}]`;
          }

          if (currentValue && typeof currentValue === "object") {
            if (seen.has(currentValue)) {
              return "[Circular]";
            }

            seen.add(currentValue);
          }

          return currentValue;
        },
        2
      );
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
          args: Array.from(args, serialize),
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

  window.addEventListener("error", (event) => {
    emit("error", [event.message, `${event.filename}:${event.lineno}`]);
  });

  window.addEventListener("unhandledrejection", (event) => {
    emit("error", ["Unhandled promise rejection", serialize(event.reason)]);
  });

  emit("info", ["Appzillon page bridge attached"]);
})();
