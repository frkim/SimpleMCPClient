const jwt = (() => {
  function decode(input) {
    const raw = typeof input === "string" ? input.trim().replace(/^Bearer\s+/i, "") : "";
    if (!raw) throw new Error("Paste a JWT in the bearer-token field first.");
    const parts = raw.split(".");
    if (parts.length !== 3) {
      throw new Error("Expected a three-part JWT (header.payload.signature). Opaque tokens and encrypted JWEs cannot be decoded here.");
    }
    if (parts.some((part, index) => !/^[A-Za-z0-9_-]*$/.test(part) || (index < 2 && !part) || part.length % 4 === 1)) {
      throw new Error("The JWT contains invalid base64url data.");
    }
    return {
      raw,
      header: decodeObject(parts[0], "header"),
      payload: decodeObject(parts[1], "payload"),
      signature: parts[2]
    };
  }

  function decodeObject(part, name) {
    let value;
    try {
      const binary = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw new Error(`The JWT ${name} must contain valid UTF-8 JSON.`);
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`The JWT ${name} must be a JSON object.`);
    }
    return value;
  }

  function findTokens(value) {
    const tokens = new Set();
    const pending = [value];
    while (pending.length) {
      const current = pending.pop();
      if (current && typeof current === "object") {
        pending.push(...Object.values(current).reverse());
      } else if (typeof current === "string") {
        const candidates = current.match(/(?<![A-Za-z0-9_+\/.-])[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*){2,}(?![A-Za-z0-9_+\/=-])/g) ?? [];
        for (const candidate of candidates) {
          try {
            tokens.add(decode(candidate).raw);
          } catch {
            // Ordinary response text and opaque tokens are not JWTs.
          }
        }
      }
    }
    return [...tokens];
  }

  return { decode, findTokens };
})();
