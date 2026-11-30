function Te(e) {
  const t = Object.values(e).filter((r) => typeof r == "number");
  return Object.entries(e).filter(([r, o]) => t.indexOf(+r) === -1).map(([r, o]) => o);
}
function nt(e, t = "|") {
  return e.map((n) => Jt(n)).join(t);
}
function je(e, t) {
  return typeof t == "bigint" ? t.toString() : t;
}
class xn {
  constructor(t) {
    this._getter = t, this._value = void 0;
  }
  get value() {
    const t = this._getter;
    return t !== void 0 && (this._value = t(), this._getter = void 0), this._value;
  }
}
function Me(e) {
  return new xn(e);
}
function Fn(e) {
  return e == null;
}
function Le(e) {
  const t = e.startsWith("^") ? 1 : 0, n = e.endsWith("$") ? e.length - 1 : e.length;
  return e.slice(t, n);
}
function Un(e, t) {
  const n = e / t, r = Math.round(n), o = 4 * Number.EPSILON * Math.max(Math.abs(n), 1);
  return Math.abs(n - r) < o ? 0 : n - r;
}
function K(e, t, n) {
  Object.defineProperty(e, t, {
    value: n,
    writable: !0,
    enumerable: !0,
    configurable: !0
  });
}
function xt(e) {
  const t = Object.getOwnPropertyDescriptor(e, "shape");
  return t?.get ? t.get.raw : t?.value;
}
function D(e) {
  return xt(e._zod.def) ?? e._zod.def.shape;
}
function Ft(e, t, n) {
  Object.defineProperty(e, t, {
    get() {
      const r = n();
      return K(this, t, r), r;
    },
    enumerable: !0,
    configurable: !0
  });
}
function Ut(e, t, n) {
  t in e ? K(e, t, n) : e[t] = n;
}
function J(e, t, n, r) {
  const o = D(t);
  for (const i of n) {
    const s = Object.getOwnPropertyDescriptor(o, i);
    s.enumerable && (s.get ? Ft(e, i, () => {
      const c = t._zod.def.shape[i];
      return r ? r(c, i) : c;
    }) : Ut(e, i, r ? r(s.value, i) : s.value));
  }
}
function Mn(e, t) {
  for (const n of Reflect.ownKeys(t)) {
    const r = Object.getOwnPropertyDescriptor(t, n);
    r.enumerable && (r.get ? Ft(e, n, () => t[n]) : Ut(e, n, r.value));
  }
}
function I(...e) {
  const t = {};
  for (const n of e) {
    const r = Object.getOwnPropertyDescriptors(n);
    Object.assign(t, r);
  }
  return Object.defineProperties({}, t);
}
function Ln(e) {
  return JSON.stringify(e);
}
function Jn(e) {
  return e.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
const Mt = "captureStackTrace" in Error ? Error.captureStackTrace : (...e) => {
};
function he(e) {
  return typeof e == "object" && e !== null && !Array.isArray(e);
}
const Kn = /* @__PURE__ */ Me(() => {
  if (R.jitless || typeof navigator < "u" && navigator?.userAgent?.includes("Cloudflare"))
    return !1;
  try {
    const e = Function;
    return new e(""), !0;
  } catch {
    return !1;
  }
});
function ie(e) {
  if (he(e) === !1)
    return !1;
  const t = e.constructor;
  if (t === void 0 || typeof t != "function")
    return !0;
  const n = t.prototype;
  return !(he(n) === !1 || Object.prototype.hasOwnProperty.call(n, "isPrototypeOf") === !1);
}
function Lt(e) {
  return ie(e) ? { ...e } : Array.isArray(e) ? [...e] : e instanceof Map ? new Map(e) : e instanceof Set ? new Set(e) : e;
}
const Bn = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
function ye(e) {
  return e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function U(e, t, n) {
  const r = new e._zod.constr(t ?? e._zod.def);
  return (!t || n?.parent) && (r._zod.parent = e), r;
}
function _(e) {
  const t = e;
  if (!t)
    return {};
  if (typeof t == "string")
    return { error: () => t };
  if (t?.message !== void 0) {
    if (t?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    t.error = t.message;
  }
  return delete t.message, typeof t.error == "string" ? { ...t, error: () => t.error } : t;
}
function Jt(e) {
  return typeof e == "bigint" ? e.toString() + "n" : typeof e == "string" ? `"${e}"` : `${e}`;
}
function Vn(e) {
  return Object.keys(e).filter((t) => e[t]._zod.optin !== void 0 && e[t]._zod.optout === "optional");
}
const Kt = {
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}, Wn = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function Gn(e, t) {
  const n = e._zod.def, r = n.checks;
  if (r && r.length > 0)
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  const i = {};
  return J(i, e, we(e, t)), U(e, I(n, { shape: i, checks: [] }));
}
function we(e, t) {
  const n = D(e), r = [];
  for (const o of Reflect.ownKeys(t)) {
    if (!Object.getOwnPropertyDescriptor(n, o)?.enumerable)
      throw new Error(`Unrecognized key: "${String(o)}"`);
    t[o] && r.push(o);
  }
  return r;
}
function qn(e, t) {
  const n = e._zod.def, r = n.checks;
  if (r && r.length > 0)
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  const i = new Set(we(e, t)), s = {};
  return J(s, e, Reflect.ownKeys(D(e)).filter((c) => !i.has(c))), U(e, I(n, { shape: s, checks: [] }));
}
function Yn(e, t) {
  if (!ie(t))
    throw new Error("Invalid input to extend: expected a plain object");
  const n = e._zod.def.checks;
  if (n && n.length > 0) {
    const o = D(e);
    for (const i of Reflect.ownKeys(t))
      if (Object.getOwnPropertyDescriptor(o, i) !== void 0)
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
  }
  return U(e, I(e._zod.def, { shape: Bt(e, t) }));
}
function Bt(e, t) {
  const n = {};
  return J(n, e, Reflect.ownKeys(D(e))), Mn(n, t), n;
}
function Xn(e, t) {
  if (!ie(t))
    throw new Error("Invalid input to safeExtend: expected a plain object");
  return U(e, I(e._zod.def, { shape: Bt(e, t) }));
}
function Hn(e, t) {
  if (!t?._zod?.def)
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  if (e._zod.def.checks?.length)
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  const n = {};
  J(n, e, Reflect.ownKeys(D(e))), J(n, t, Reflect.ownKeys(D(t)));
  const r = I(e._zod.def, {
    shape: n,
    get catchall() {
      return t._zod.def.catchall;
    },
    checks: t._zod.def.checks ?? []
  });
  return U(e, r);
}
function rt(e, t, n, r = "partial") {
  const i = t._zod.def.checks;
  if (i && i.length > 0)
    throw new Error(`.${r}() cannot be used on object schemas containing refinements`);
  const c = n ? new Set(we(t, n)) : void 0, u = {};
  return J(u, t, Reflect.ownKeys(D(t)), e && ((a, f) => c && !c.has(f) ? a : new e({ type: "optional", innerType: a }))), U(t, I(t._zod.def, { shape: u, checks: [] }));
}
function Qn(e, t, n) {
  const r = n ? new Set(we(t, n)) : void 0, o = {};
  return J(o, t, Reflect.ownKeys(D(t)), (i, s) => (
    // overwrite with non-optional
    r && !r.has(s) ? i : new e({ type: "nonoptional", innerType: i })
  )), U(t, I(t._zod.def, { shape: o }));
}
function C(e, t = 0) {
  if (e.aborted === !0)
    return !0;
  for (let n = t; n < e.issues.length; n++)
    if (e.issues[n]?.continue !== !0)
      return !0;
  return !1;
}
function er(e, t = 0) {
  if (e.aborted === !0)
    return !0;
  for (let n = t; n < e.issues.length; n++)
    if (e.issues[n]?.continue === !1)
      return !0;
  return !1;
}
function Vt(e, t) {
  return t.map((n) => {
    var r;
    return (r = n).path ?? (r.path = []), n.path.unshift(e), n;
  });
}
function H(e) {
  return typeof e == "string" ? e : e?.message;
}
function ot(e) {
  const t = [];
  for (const n of e ?? []) {
    const r = n._zod.def;
    if (!/_(length|size)$|_equals$/.test(r.check))
      break;
    const o = r.maximum ?? r.length ?? r.size;
    o >= 0 && t.push([o, n]);
  }
  return t;
}
function Ne(e, t, n) {
  var r;
  for (let o = t; o < e.length; o++)
    (r = e[o]).schema ?? (r.schema = n);
}
function W(e, t, n) {
  var r;
  const o = e.inst?._zod?.traits;
  o?.has("$ZodType") && (o.has("$ZodCheck") ? (r = e).schema ?? (r.schema = e.inst) : e.schema = e.inst);
  const i = e.schema !== e.inst ? e.schema?._zod.def?.error : void 0, s = e.message ? e.message : H(e.inst?._zod.def?.error?.(e)) ?? H(i?.(e)) ?? H(t?.error?.(e)) ?? H(n.customError?.(e)) ?? H(n.localeError?.(e)) ?? "Invalid input", c = {};
  for (const u of Object.keys(e))
    u === "inst" || u === "schema" || u === "continue" || u === "input" || u === "__proto__" || (c[u] = e[u]);
  return c.path ?? (c.path = []), c.message = s, t?.reportInput && (c.input = e.input), c;
}
const tr = /[\uD800-\uDBFF]/;
function Je(e) {
  const t = e.length;
  if (!tr.test(e))
    return t;
  let n = t;
  for (let r = 0; r < t - 1; r++)
    (e.charCodeAt(r) & 64512) === 55296 && (e.charCodeAt(r + 1) & 64512) === 56320 && (n--, r++);
  return n;
}
function Ke(e) {
  return Array.isArray(e) ? "array" : typeof e == "string" ? "string" : "unknown";
}
function nr(e) {
  const t = typeof e;
  switch (t) {
    case "number":
      return Number.isNaN(e) ? "nan" : "number";
    case "object": {
      if (e === null)
        return "null";
      if (Array.isArray(e))
        return "array";
      const n = e;
      if (n && Object.getPrototypeOf(n) !== Object.prototype && "constructor" in n && n.constructor)
        return n.constructor.name;
    }
  }
  return t;
}
function se(...e) {
  const [t, n, r] = e;
  return typeof t == "string" ? {
    message: t,
    code: "custom",
    input: n,
    inst: r
  } : { ...t };
}
function rr(e, t) {
  for (const n in t) {
    const r = Object.getOwnPropertyDescriptor(t, n);
    r.get ? Object.defineProperty(e, n, { ...r, enumerable: !1 }) : or(e, n, r.value);
  }
}
function F(e, t, n, r = !0) {
  return Object.defineProperty(e, t, { configurable: !0, writable: !0, enumerable: r, value: n }), n;
}
function Wt(e, t, n) {
  return F(e, t, n, !1);
}
function Gt(e, t) {
  for (const n in e) {
    const r = e[n];
    Object.defineProperty(t, n, {
      configurable: !0,
      enumerable: !0,
      get() {
        return F(this, n, r(this));
      },
      set(o) {
        F(this, n, o);
      }
    });
  }
  return t;
}
function or(e, t, n) {
  Object.defineProperty(e, t, {
    configurable: !0,
    get() {
      return this == null ? n : F(this, t, n.bind(this));
    },
    set(r) {
      F(this, t, r);
    }
  });
}
function ir(e, t) {
  const n = Object.getPrototypeOf(e);
  return t in n ? void 0 : n;
}
let Ze, x = !1;
const sr = {
  configurable: !0,
  get() {
    x = !0;
  }
};
function b(e, t, n) {
  const r = Object.getPrototypeOf(e._zod);
  if (t in r && Ze !== e._zod) {
    Ze = void 0;
    return;
  }
  Ze = e._zod, Object.defineProperty(r, t, {
    configurable: !0,
    get() {
      Object.defineProperty(this, t, sr);
      const o = x;
      x = !1;
      try {
        const i = n(this);
        return x ? delete this[t] : Object.defineProperty(this, t, { configurable: !0, writable: !0, value: i }), x = x || o, i;
      } catch (i) {
        throw delete this[t], x = x || o, i;
      }
    },
    set(o) {
      Object.defineProperty(this, t, { configurable: !0, writable: !0, value: o });
    }
  });
}
function cr(e, t, n, r) {
  const o = ir(e, t);
  o && Object.defineProperty(o, t, {
    configurable: !0,
    get() {
      const i = { configurable: !0, writable: !0, enumerable: r, value: void 0 };
      return Object.defineProperty(this, t, i), i.value = n(this), Object.defineProperty(this, t, i), i.value;
    },
    set(i) {
      Object.defineProperty(this, t, { configurable: !0, writable: !0, enumerable: r, value: i });
    }
  });
}
const ur = "~constantCatch";
function ar(e) {
  const t = () => e;
  return t[ur] = !0, t;
}
var it;
const Se = { value: void 0, enumerable: !1 };
let st = "captureStackTrace" in Error ? Error : null;
function fr(e) {
  const t = st;
  if (t) {
    const n = t.stackTraceLimit;
    if (typeof n == "number") {
      try {
        t.stackTraceLimit = 0;
      } catch {
        return st = null, new e();
      }
      try {
        return new e();
      } finally {
        t.stackTraceLimit = n;
      }
    }
  }
  return new e();
}
function l(e, t, n, r) {
  const o = {};
  function i(p) {
    this.def = p, this.constr = d, this.traits = /* @__PURE__ */ new Set();
  }
  i.prototype = o;
  const s = n, c = s && /* @__PURE__ */ new WeakSet();
  function u(p, h) {
    if (p._zod) {
      if (p._zod.traits.has(e))
        return;
    } else {
      Se.value = new i(h);
      try {
        Object.defineProperty(p, "_zod", Se);
      } finally {
        Se.value = void 0;
      }
    }
    if (p._zod.traits.add(e), t(p, h), c) {
      const v = Object.getPrototypeOf(p), g = p._zod.constr.prototype;
      let y = v;
      for (; y && y !== g; )
        y = Object.getPrototypeOf(y);
      const T = y ?? v;
      c.has(T) || (c.add(T), rr(T, s));
    }
    const m = d.prototype;
    for (const v in m)
      Object.prototype.hasOwnProperty.call(m, v) && (v in p || (p[v] = m[v].bind(p)));
  }
  const a = r?.Parent ?? Object;
  class f extends a {
  }
  Object.defineProperty(f, "name", { value: e });
  function d(p) {
    const h = r?.Parent ? fr(f) : this;
    u(h, p);
    const m = h._zod.deferred;
    if (m) {
      for (const g of m)
        g();
      h._zod.deferred = void 0;
    }
    const v = globalThis.__zod_globalConfig?.postProcessor;
    return v && v(h), h;
  }
  return Object.defineProperty(d, "init", { value: u }), Object.defineProperty(d, Symbol.hasInstance, {
    value: (p) => r?.Parent && p instanceof r.Parent ? !0 : p?._zod?.traits?.has(e)
  }), Object.defineProperty(d, "name", { value: e }), d;
}
class L extends Error {
  constructor() {
    super("Encountered Promise during synchronous parse. Use .parseAsync() instead.");
  }
}
class qt extends Error {
  constructor(t) {
    super(`Encountered unidirectional transform during encode: ${t}`), this.name = "ZodEncodeError";
  }
}
(it = globalThis).__zod_globalConfig ?? (it.__zod_globalConfig = {});
const R = globalThis.__zod_globalConfig;
function M(e) {
  return e && Object.assign(R, e), R;
}
function lr() {
  const e = this._zod;
  return e.message ?? (e.message = JSON.stringify(e.def, je, 2)), e.message;
}
function dr(e) {
  this._zod.message = e;
}
const pr = {
  get: lr,
  set: dr,
  enumerable: !0,
  configurable: !0
}, Pe = { value: void 0, enumerable: !1 }, ct = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]), hr = (e, t) => {
  e.name = "$ZodError", Pe.value = t, Object.defineProperty(e, "issues", Pe), Pe.value = void 0, Object.defineProperty(e, "message", pr);
  const n = Object.getPrototypeOf(e);
  ct.has(n) || (ct.add(n), Object.defineProperty(n, "toString", {
    configurable: !0,
    enumerable: !1,
    get() {
      const r = () => this.message;
      return Object.defineProperty(this, "toString", { value: r, configurable: !0, writable: !0 }), r;
    },
    set(r) {
      Object.defineProperty(this, "toString", { value: r, configurable: !0, writable: !0 });
    }
  }));
}, mr = l("$ZodError", hr);
function _r(e, t, n) {
  return Object.prototype.hasOwnProperty.call(e, t) || (t === "__proto__" ? Object.defineProperty(e, t, { value: n(), writable: !0, enumerable: !0, configurable: !0 }) : e[t] = n()), e[t];
}
function gr(e, t = (n) => n.message) {
  const n = {}, r = [];
  for (const o of e.issues)
    o.path.length > 0 ? _r(n, o.path[0], () => []).push(t(o)) : r.push(t(o));
  return { formErrors: r, fieldErrors: n };
}
function vr(e, t = (n) => n.message) {
  const n = { _errors: [] }, r = (o, i = []) => {
    for (const s of o.issues)
      if (s.code === "invalid_union" && s.errors.length)
        s.errors.map((c) => r({ issues: c }, [...i, ...s.path]));
      else if (s.code === "invalid_key")
        r({ issues: s.issues }, [...i, ...s.path]);
      else if (s.code === "invalid_element")
        r({ issues: s.issues }, [...i, ...s.path]);
      else {
        const c = [...i, ...s.path];
        if (c.length === 0)
          n._errors.push(t(s));
        else {
          let u = n, a = 0;
          for (; a < c.length; ) {
            const f = c[a], d = a === c.length - 1;
            if (f === "_errors") {
              d && u._errors.push(t(s)), a++;
              continue;
            }
            Object.prototype.hasOwnProperty.call(u, f) || Object.defineProperty(u, f, {
              value: { _errors: [] },
              enumerable: !0,
              writable: !0,
              configurable: !0
            });
            const p = u[f];
            d && p._errors.push(t(s)), u = p, a++;
          }
        }
      }
  };
  return r(e), n;
}
function ze(e, t) {
  return { callee: t?.callee ?? e, Err: t?.Err };
}
const Be = (e) => {
  const t = (n, r, o, i) => {
    const s = o ? { ...o, async: !1 } : { async: !1 }, c = n._zod.run({ value: r, issues: [] }, s);
    if (c instanceof Promise)
      throw new L();
    if (c.issues.length) {
      const u = new (i?.Err ?? e)(c.issues.map((a) => W(a, s, M())));
      throw Mt(u, i?.callee ?? t), u;
    }
    return c.value;
  };
  return t;
}, Ve = (e) => {
  const t = async (n, r, o, i) => {
    const s = o ? { ...o, async: !0 } : { async: !0 };
    let c = n._zod.run({ value: r, issues: [] }, s);
    if (c instanceof Promise && (c = await c), c.issues.length) {
      const u = new (i?.Err ?? e)(c.issues.map((a) => W(a, s, M())));
      throw Mt(u, i?.callee ?? t), u;
    }
    return c.value;
  };
  return t;
}, We = (e) => (t, n, r) => {
  const o = r ? { ...r, async: !1 } : { async: !1 }, i = t._zod.run({ value: n, issues: [] }, o);
  if (i instanceof Promise)
    throw new L();
  return i.issues.length ? Yt(e, i.issues, o) : { success: !0, data: i.value };
};
function Yt(e, t, n) {
  let r;
  return {
    success: !1,
    get error() {
      return r || (r = new e(t.map((o) => W(o, n, M()))), t = void 0, n = void 0), r;
    },
    set error(o) {
      r = o, t = void 0, n = void 0;
    }
  };
}
const Ge = (e) => async (t, n, r) => {
  const o = r ? { ...r, async: !0 } : { async: !0 };
  let i = t._zod.run({ value: n, issues: [] }, o);
  return i instanceof Promise && (i = await i), i.issues.length ? Yt(e, i.issues, o) : { success: !0, data: i.value };
}, br = /* @__PURE__ */ Symbol.for("zod.compile.invalid"), yr = /* @__PURE__ */ Symbol.for("zod.compile.fallback"), wr = ((e, t, n) => {
  const r = e._zod.bag.validator;
  if (r !== void 0) {
    if (r(t) !== br)
      return !0;
    if (r.definite === !0 && n === void 0)
      return !1;
  }
  return zr(e, t, n);
});
function zr(e, t, n) {
  const r = n ? { ...n, async: !1, abortEarly: !0 } : { async: !1, abortEarly: !0 }, o = e._zod.bag.fallbackRun;
  let i;
  if (o ? (r[yr] = !0, i = o({ value: t, issues: [] }, r)) : i = e._zod.run({ value: t, issues: [] }, r), i instanceof Promise)
    throw new L();
  return i.issues.length === 0;
}
const kr = async (e, t, n) => {
  const r = n ? { ...n, async: !0, abortEarly: !0 } : { async: !0, abortEarly: !0 };
  let o = e._zod.run({ value: t, issues: [] }, r);
  return o instanceof Promise && (o = await o), o.issues.length === 0;
}, $r = (e) => {
  const t = Be(e), n = (r, o, i, s) => {
    const c = i ? { ...i, direction: "backward" } : { direction: "backward" };
    return t(r, o, c, ze(n, s));
  };
  return n;
}, Or = (e) => {
  const t = Be(e), n = (r, o, i, s) => t(r, o, i, ze(n, s));
  return n;
}, Zr = (e) => {
  const t = Ve(e), n = async (r, o, i, s) => {
    const c = i ? { ...i, direction: "backward" } : { direction: "backward" };
    return await t(r, o, c, ze(n, s));
  };
  return n;
}, Sr = (e) => {
  const t = Ve(e), n = async (r, o, i, s) => await t(r, o, i, ze(n, s));
  return n;
}, Pr = (e) => (t, n, r) => {
  const o = r ? { ...r, direction: "backward" } : { direction: "backward" };
  return We(e)(t, n, o);
}, Er = (e) => (t, n, r) => We(e)(t, n, r), Ir = (e) => async (t, n, r) => {
  const o = r ? { ...r, direction: "backward" } : { direction: "backward" };
  return Ge(e)(t, n, o);
}, Ar = (e) => async (t, n, r) => Ge(e)(t, n, r), Tr = /^[cC][0-9a-z]{6,}$/, jr = /^[0-9a-z]+$/, Nr = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/, Rr = /^[0-9a-vA-V]{20}$/, Cr = /^[A-Za-z0-9]{27}$/, Dr = /^[a-zA-Z0-9_-]{21}$/;
function xr(e) {
  return new RegExp(`^[a-zA-Z0-9_-]{${e}}$`);
}
const Fr = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/, Ur = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/, ut = (e) => e ? new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${e}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`) : /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/, Mr = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/, Lr = "^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$";
function Jr() {
  return new RegExp(Lr, "u");
}
const Kr = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/, Br = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/, Vr = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/, Wr = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/, Gr = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/, qr = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/, Yr = /^https?$/, Xr = /^\+[1-9]\d{6,14}$/, Xt = "(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))";
function Hr(e) {
  return new RegExp(`^${e}$`);
}
const Qr = /* @__PURE__ */ Hr(Xt);
function Re(e) {
  const t = "(?:[01]\\d|2[0-3]):[0-5]\\d";
  return typeof e.precision == "number" ? e.precision === -1 ? `${t}` : e.precision === 0 ? `${t}:[0-5]\\d` : `${t}:[0-5]\\d\\.\\d{${e.precision}}` : e.seconds ? `${t}:[0-5]\\d(?:\\.\\d+)?` : `${t}(?::[0-5]\\d(?:\\.\\d+)?)?`;
}
function eo(e) {
  return new RegExp(`^${Re(e)}$`);
}
function to(e) {
  const t = ["Z"];
  e.offset && t.push("([+-](?:[01]\\d|2[0-3]):[0-5]\\d)");
  const n = `${Re({ precision: e.precision, seconds: !0 })}(?:${t.join("|")})`, r = e.local ? `${n}|${Re({ precision: e.precision })}` : n;
  return new RegExp(`^${Xt}T(?:${r})$`);
}
const no = /^[\s\S]{0,}$/, ro = /^-?\d+(?:\.\d+)?$/, oo = /^(?:true|false)$/i, io = /^[^A-Z]*$/, so = /^[^a-z]*$/, E = /* @__PURE__ */ l("$ZodCheck", (e, t) => {
  var n;
  e._zod ?? (e._zod = {}), e._zod.def = t, (n = e._zod).onattach ?? (n.onattach = []);
}), qe = (e) => {
  const t = e.value;
  return !Fn(t) && t.length !== void 0;
}, me = {
  number: "number",
  bigint: "bigint",
  object: "date"
}, Ht = /* @__PURE__ */ l("$ZodCheckLessThan", (e, t) => {
  E.init(e, t);
  const n = me[typeof t.value];
  e._zod.check = (r) => {
    (t.inclusive ? r.value <= t.value : r.value < t.value) || r.issues.push({
      origin: me[typeof r.value] ?? n,
      code: "too_big",
      maximum: typeof t.value == "object" ? t.value.getTime() : t.value,
      input: r.value,
      inclusive: t.inclusive,
      inst: e,
      continue: !t.abort
    });
  };
}), Qt = /* @__PURE__ */ l("$ZodCheckGreaterThan", (e, t) => {
  E.init(e, t);
  const n = me[typeof t.value];
  e._zod.check = (r) => {
    (t.inclusive ? r.value >= t.value : r.value > t.value) || r.issues.push({
      origin: me[typeof r.value] ?? n,
      code: "too_small",
      minimum: typeof t.value == "object" ? t.value.getTime() : t.value,
      input: r.value,
      inclusive: t.inclusive,
      inst: e,
      continue: !t.abort
    });
  };
}), co = /* @__PURE__ */ l("$ZodCheckMultipleOf", (e, t) => {
  E.init(e, t), e._zod.check = (n) => {
    if (typeof n.value != typeof t.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    (typeof n.value == "bigint" ? (
      // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
      t.value !== BigInt(0) && n.value % t.value === BigInt(0)
    ) : Un(n.value, t.value) === 0) || n.issues.push({
      origin: typeof n.value,
      code: "not_multiple_of",
      divisor: t.value,
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
}), uo = /* @__PURE__ */ l("$ZodCheckNumberFormat", (e, t) => {
  E.init(e, t), t.format = t.format || "float64";
  const n = t.format?.includes("int"), r = n ? "int" : "number", [o, i] = Kt[t.format];
  e._zod.check = (s) => {
    const c = s.value;
    if (n) {
      if (!Number.isInteger(c)) {
        s.issues.push({
          expected: r,
          format: t.format,
          code: "invalid_type",
          continue: !1,
          input: c,
          inst: e
        });
        return;
      }
      if (!Number.isSafeInteger(c)) {
        c > 0 ? s.issues.push({
          input: c,
          code: "too_big",
          maximum: Number.MAX_SAFE_INTEGER,
          note: "Integers must be within the safe integer range.",
          inst: e,
          origin: r,
          inclusive: !0,
          continue: !t.abort
        }) : s.issues.push({
          input: c,
          code: "too_small",
          minimum: Number.MIN_SAFE_INTEGER,
          note: "Integers must be within the safe integer range.",
          inst: e,
          origin: r,
          inclusive: !0,
          continue: !t.abort
        });
        return;
      }
    }
    c < o && s.issues.push({
      origin: "number",
      input: c,
      code: "too_small",
      minimum: o,
      inclusive: !0,
      inst: e,
      continue: !t.abort
    }), c > i && s.issues.push({
      origin: "number",
      input: c,
      code: "too_big",
      maximum: i,
      inclusive: !0,
      inst: e,
      continue: !t.abort
    });
  };
}), ao = /* @__PURE__ */ l("$ZodCheckMaxLength", (e, t) => {
  var n;
  E.init(e, t), (n = e._zod.def).when ?? (n.when = qe), e._zod.check = (r) => {
    const o = r.value, i = o.length;
    if ((typeof o == "string" && i > t.maximum ? Je(o) : i) <= t.maximum)
      return;
    const c = Ke(o);
    r.issues.push({
      origin: c,
      code: "too_big",
      maximum: t.maximum,
      inclusive: !0,
      input: o,
      inst: e,
      continue: !t.abort
    });
  };
}), fo = /* @__PURE__ */ l("$ZodCheckMinLength", (e, t) => {
  var n;
  E.init(e, t), (n = e._zod.def).when ?? (n.when = qe), e._zod.check = (r) => {
    const o = r.value, i = o.length;
    if ((typeof o == "string" && i >= t.minimum && i < t.minimum * 2 ? Je(o) : i) >= t.minimum)
      return;
    const c = Ke(o);
    r.issues.push({
      origin: c,
      code: "too_small",
      minimum: t.minimum,
      inclusive: !0,
      input: o,
      inst: e,
      continue: !t.abort
    });
  };
}), lo = /* @__PURE__ */ l("$ZodCheckLengthEquals", (e, t) => {
  var n;
  E.init(e, t), (n = e._zod.def).when ?? (n.when = qe), e._zod.check = (r) => {
    const o = r.value, i = o.length, s = typeof o == "string" && i >= t.length && i <= t.length * 2 ? Je(o) : i;
    if (s === t.length)
      return;
    const c = Ke(o), u = s > t.length;
    r.issues.push({
      origin: c,
      ...u ? { code: "too_big", maximum: t.length } : { code: "too_small", minimum: t.length },
      inclusive: !0,
      exact: !0,
      input: r.value,
      inst: e,
      continue: !t.abort
    });
  };
}), ke = /* @__PURE__ */ l("$ZodCheckStringFormat", (e, t) => {
  var n, r;
  E.init(e, t), t.pattern ? (n = e._zod).check ?? (n.check = (o) => {
    t.pattern.lastIndex = 0, !t.pattern.test(o.value) && o.issues.push({
      origin: "string",
      code: "invalid_format",
      format: t.format,
      input: o.value,
      ...t.pattern ? { pattern: t.pattern.toString() } : {},
      inst: e,
      continue: !t.abort
    });
  }) : (r = e._zod).check ?? (r.check = () => {
  });
}), po = /* @__PURE__ */ l("$ZodCheckRegex", (e, t) => {
  ke.init(e, t), e._zod.check = (n) => {
    t.pattern.lastIndex = 0, !t.pattern.test(n.value) && n.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: n.value,
      pattern: t.pattern.toString(),
      inst: e,
      continue: !t.abort
    });
  };
}), ho = /* @__PURE__ */ l("$ZodCheckLowerCase", (e, t) => {
  t.pattern ?? (t.pattern = io), ke.init(e, t);
}), mo = /* @__PURE__ */ l("$ZodCheckUpperCase", (e, t) => {
  t.pattern ?? (t.pattern = so), ke.init(e, t);
}), _o = /* @__PURE__ */ l("$ZodCheckIncludes", (e, t) => {
  E.init(e, t);
  const n = ye(t.includes), r = new RegExp(typeof t.position == "number" ? `^.{${t.position},}${n}` : n);
  t.pattern = r, e._zod.check = (o) => {
    o.value.includes(t.includes, t.position) || o.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: t.includes,
      input: o.value,
      inst: e,
      continue: !t.abort
    });
  };
}), go = /* @__PURE__ */ l("$ZodCheckStartsWith", (e, t) => {
  E.init(e, t);
  const n = new RegExp(`^${ye(t.prefix)}.*`);
  t.pattern ?? (t.pattern = n), e._zod.check = (r) => {
    r.value.startsWith(t.prefix) || r.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: t.prefix,
      input: r.value,
      inst: e,
      continue: !t.abort
    });
  };
}), vo = /* @__PURE__ */ l("$ZodCheckEndsWith", (e, t) => {
  E.init(e, t);
  const n = new RegExp(`.*${ye(t.suffix)}$`);
  t.pattern ?? (t.pattern = n), e._zod.check = (r) => {
    r.value.endsWith(t.suffix) || r.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: t.suffix,
      input: r.value,
      inst: e,
      continue: !t.abort
    });
  };
}), bo = /* @__PURE__ */ l("$ZodCheckOverwrite", (e, t) => {
  E.init(e, t), e._zod.check = (n) => {
    n.value = t.tx(n.value);
  };
});
class yo {
  constructor(t = [], n = {}) {
    this.content = [], this.indent = 0, this.args = t, this.closed = n;
  }
  // the compiler catches a child's throw and keeps writing into this doc, so the indent has to unwind with it
  indented(t) {
    this.indent += 1;
    try {
      t(this);
    } finally {
      this.indent -= 1;
    }
  }
  write(t) {
    if (typeof t == "function") {
      t(this, { execution: "sync" }), t(this, { execution: "async" });
      return;
    }
    const r = t.split(`
`).filter((s) => s), o = Math.min(...r.map((s) => s.length - s.trimStart().length)), i = r.map((s) => s.slice(o)).map((s) => " ".repeat(this.indent * 2) + s);
    for (const s of i)
      this.content.push(s);
  }
  compile() {
    const t = Function, n = this?.content ?? [""];
    return new t(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${n.join(`
`)}
};`)(...Object.values(this.closed));
  }
}
const wo = {
  major: 4,
  minor: 6,
  patch: 7
}, $ = /* @__PURE__ */ l("$ZodType", (e, t) => {
  var n;
  e ?? (e = {}), e._zod.def = t, e._zod.bag = e._zod.bag || {}, e._zod.version = wo;
  const r = e._zod.def.checks, o = e._zod.traits.has("$ZodCheck") ? [e, ...r ?? []] : r?.length ? [...r] : [];
  for (const i of o)
    for (const s of i._zod.onattach)
      s(e);
  if (o.length === 0)
    (n = e._zod).deferred ?? (n.deferred = []), e._zod.deferred?.push(() => {
      e._zod.run = e._zod.parse;
    });
  else {
    const i = (c, u, a) => {
      if (c.memo)
        return c;
      let f = C(c), d;
      for (const p of u) {
        if (p._zod.def.when) {
          if (er(c) || !p._zod.def.when(c))
            continue;
        } else if (f)
          continue;
        const h = c.issues.length, m = p._zod.check(c);
        if (m instanceof Promise && a?.async === !1)
          throw new L();
        if (d || m instanceof Promise)
          d = (d ?? Promise.resolve()).then(async () => {
            await m, c.issues.length !== h && (Ne(c.issues, h, e), f || (f = C(c, h)));
          });
        else {
          if (c.issues.length === h)
            continue;
          Ne(c.issues, h, e), f || (f = C(c, h));
        }
      }
      return d ? d.then(() => c) : c;
    }, s = (c, u, a) => {
      if (C(c))
        return c.aborted = !0, c;
      const f = i(u, o, a);
      if (f instanceof Promise) {
        if (a.async === !1)
          throw new L();
        return f.then((d) => e._zod.parse(d, a));
      }
      return e._zod.parse(f, a);
    };
    e._zod.run = (c, u) => {
      if (u.skipChecks)
        return e._zod.parse(c, u);
      if (u.direction === "backward") {
        const f = e._zod.parse({ value: c.value, issues: [] }, { ...u, skipChecks: !0 });
        return f instanceof Promise ? f.then((d) => s(d, c, u)) : s(f, c, u);
      }
      const a = e._zod.parse(c, u);
      if (a instanceof Promise) {
        if (u.async === !1)
          throw new L();
        return a.then((f) => i(f, o, u));
      }
      return i(a, o, u);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return Wt(this, "~standard", tn(this));
  },
  set "~standard"(e) {
    F(this, "~standard", e);
  }
}), en = (e, t) => e.issues.length ? { issues: e.issues.map((n) => W(n, t, M())) } : { value: e.value };
async function zo(e, t) {
  const n = { async: !0 };
  return en(await e._zod.run({ value: t, issues: [] }, n), n);
}
function tn(e) {
  return {
    validate: (t) => {
      const n = { async: !1 };
      try {
        const r = e._zod.run({ value: t, issues: [] }, n);
        if (!(r instanceof Promise))
          return en(r, n);
      } catch {
      }
      return zo(e, t);
    },
    vendor: "zod",
    version: 1
  };
}
const Ye = /* @__PURE__ */ l("$ZodString", (e, t) => {
  $.init(e, t), e._zod.pattern = t.pattern ?? no, e._zod.parse = (n, r) => {
    if (t.coerce)
      try {
        n.value = String(n.value);
      } catch {
      }
    return typeof n.value == "string" || n.issues.push({
      expected: "string",
      code: "invalid_type",
      input: n.value,
      inst: e
    }), n;
  };
}), z = /* @__PURE__ */ l("$ZodStringFormat", (e, t) => {
  ke.init(e, t), Ye.init(e, t);
}), ko = /* @__PURE__ */ l("$ZodGUID", (e, t) => {
  t.pattern ?? (t.pattern = Ur), z.init(e, t);
}), $o = /* @__PURE__ */ l("$ZodUUID", (e, t) => {
  if (t.version) {
    const r = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    }[t.version];
    if (r === void 0)
      throw new Error(`Invalid UUID version: "${t.version}"`);
    t.pattern ?? (t.pattern = ut(r));
  } else
    t.pattern ?? (t.pattern = ut());
  z.init(e, t);
}), Oo = /* @__PURE__ */ l("$ZodEmail", (e, t) => {
  t.pattern ?? (t.pattern = Mr), z.init(e, t);
}), nn = 1, _e = 2;
function rn(e) {
  try {
    return typeof URL < "u" && typeof URL.canParse == "function" ? URL.canParse(e) : (new URL(e), !0);
  } catch {
    return !1;
  }
}
function Zo(e, t) {
  return !("normalize" in t) && !("hostname" in t) && !("protocol" in t) ? rn(e) || _e : So(e, t);
}
function So(e, t) {
  if (!t.normalize && t.protocol?.source === Yr.source && !/^https?:\/\//i.test(e))
    return nn;
  try {
    if (typeof URL < "u") {
      const n = URL;
      if (typeof n.parse == "function")
        return n.parse(e) ?? _e;
    }
    return new URL(e);
  } catch {
    return _e;
  }
}
const Po = /[\t\n\r]/g;
function at(e) {
  return e.replace(Po, "");
}
function Eo(e, t) {
  return t.lastIndex = 0, t.test(e.hostname);
}
function Io(e, t) {
  return t.lastIndex = 0, t.test(e.protocol.endsWith(":") ? e.protocol.slice(0, -1) : e.protocol);
}
const Ao = /* @__PURE__ */ l("$ZodURL", (e, t) => {
  z.init(e, t), e._zod.check = (n) => {
    try {
      const r = n.value.trim(), o = Zo(r, t);
      if (o === nn) {
        n.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: n.value,
          inst: e,
          continue: !t.abort
        });
        return;
      }
      if (o === _e) {
        n.issues.push({
          code: "invalid_format",
          format: "url",
          input: n.value,
          inst: e,
          continue: !t.abort
        });
        return;
      }
      if (o === !0) {
        n.value = at(r);
        return;
      }
      t.hostname && !Eo(o, t.hostname) && n.issues.push({
        code: "invalid_format",
        format: "url",
        note: "Invalid hostname",
        pattern: t.hostname.source,
        input: n.value,
        inst: e,
        continue: !t.abort
      }), t.protocol && !Io(o, t.protocol) && n.issues.push({
        code: "invalid_format",
        format: "url",
        note: "Invalid protocol",
        pattern: t.protocol.source,
        input: n.value,
        inst: e,
        continue: !t.abort
      }), n.value = t.normalize ? o.href : at(r);
      return;
    } catch {
      n.issues.push({
        code: "invalid_format",
        format: "url",
        input: n.value,
        inst: e,
        continue: !t.abort
      });
    }
  };
}), To = /* @__PURE__ */ l("$ZodEmoji", (e, t) => {
  t.pattern ?? (t.pattern = Jr()), z.init(e, t);
}), jo = /* @__PURE__ */ l("$ZodNanoID", (e, t) => {
  if (t.length !== void 0 && (!Number.isInteger(t.length) || t.length < 1))
    throw new Error(`Invalid nanoid length: ${t.length}`);
  t.pattern ?? (t.pattern = t.length === void 0 ? Dr : xr(t.length)), z.init(e, t);
}), No = /* @__PURE__ */ l("$ZodCUID", (e, t) => {
  t.pattern ?? (t.pattern = Tr), z.init(e, t);
}), Ro = /* @__PURE__ */ l("$ZodCUID2", (e, t) => {
  t.pattern ?? (t.pattern = jr), z.init(e, t);
}), Co = /* @__PURE__ */ l("$ZodULID", (e, t) => {
  t.pattern ?? (t.pattern = Nr), z.init(e, t);
}), Do = /* @__PURE__ */ l("$ZodXID", (e, t) => {
  t.pattern ?? (t.pattern = Rr), z.init(e, t);
}), xo = /* @__PURE__ */ l("$ZodKSUID", (e, t) => {
  t.pattern ?? (t.pattern = Cr), z.init(e, t);
}), Fo = /* @__PURE__ */ l("$ZodISODateTime", (e, t) => {
  t.pattern ?? (t.pattern = to(t)), z.init(e, t);
}), Uo = /* @__PURE__ */ l("$ZodISODate", (e, t) => {
  t.pattern ?? (t.pattern = Qr), z.init(e, t);
}), Mo = /* @__PURE__ */ l("$ZodISOTime", (e, t) => {
  t.pattern ?? (t.pattern = eo(t)), z.init(e, t);
}), Lo = /* @__PURE__ */ l("$ZodISODuration", (e, t) => {
  t.pattern ?? (t.pattern = Fr), z.init(e, t);
}), Jo = /* @__PURE__ */ l("$ZodIPv4", (e, t) => {
  t.pattern ?? (t.pattern = Kr), z.init(e, t);
}), Ko = /^[0-9a-fA-F:.]+$/;
function on(e) {
  return Ko.test(e) ? rn(`http://[${e}]`) : !1;
}
const Bo = /* @__PURE__ */ l("$ZodIPv6", (e, t) => {
  t.pattern ?? (t.pattern = Br), z.init(e, t), e._zod.check = (n) => {
    on(n.value) || n.issues.push({
      code: "invalid_format",
      format: "ipv6",
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
}), Vo = /* @__PURE__ */ l("$ZodCIDRv4", (e, t) => {
  t.pattern ?? (t.pattern = Vr), z.init(e, t);
});
function Wo(e) {
  const t = e.split("/");
  if (t.length !== 2)
    return !1;
  const [n, r] = t;
  if (!r)
    return !1;
  const o = Number(r);
  return `${o}` !== r || o < 0 || o > 128 ? !1 : on(n);
}
const Go = /* @__PURE__ */ l("$ZodCIDRv6", (e, t) => {
  t.pattern ?? (t.pattern = Wr), z.init(e, t), e._zod.check = (n) => {
    Wo(n.value) || n.issues.push({
      code: "invalid_format",
      format: "cidrv6",
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
});
function sn(e) {
  if (e === "")
    return !0;
  if (/\s/.test(e) || e.length % 4 !== 0)
    return !1;
  try {
    return atob(e), !0;
  } catch {
    return !1;
  }
}
const cn = /^[0-9a-zA-Z+/]*={0,2}$/, qo = /* @__PURE__ */ l("$ZodBase64", (e, t) => {
  t.pattern ?? (t.pattern = cn), z.init(e, t), e._zod.check = (n) => {
    sn(n.value) || n.issues.push({
      code: "invalid_format",
      format: "base64",
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
}), Xe = /^[A-Za-z0-9_-]*$/;
function Yo(e) {
  if (!Xe.test(e))
    return !1;
  const t = e.replace(/[-_]/g, (r) => r === "-" ? "+" : "/"), n = t.padEnd(Math.ceil(t.length / 4) * 4, "=");
  return sn(n);
}
const Xo = /* @__PURE__ */ l("$ZodBase64URL", (e, t) => {
  t.pattern ?? (t.pattern = Xe), z.init(e, t), e._zod.check = (n) => {
    Yo(n.value) || n.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
}), Ho = /* @__PURE__ */ l("$ZodE164", (e, t) => {
  t.pattern ?? (t.pattern = Xr), z.init(e, t);
});
function Qo(e, t = null) {
  try {
    const n = e.split(".");
    if (n.length !== 3)
      return !1;
    const [r] = n;
    if (!r)
      return !1;
    const o = JSON.parse(atob(r));
    return !("typ" in o && o?.typ !== "JWT" || !o.alg || t && (!("alg" in o) || o.alg !== t));
  } catch {
    return !1;
  }
}
const ei = /* @__PURE__ */ l("$ZodJWT", (e, t) => {
  z.init(e, t), e._zod.check = (n) => {
    Qo(n.value, t.alg) || n.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: n.value,
      inst: e,
      continue: !t.abort
    });
  };
}), un = /* @__PURE__ */ l("$ZodNumber", (e, t) => {
  $.init(e, t), e._zod.pattern = ro, e._zod.parse = (n, r) => {
    if (t.coerce)
      try {
        n.value = Number(n.value);
      } catch {
      }
    const o = n.value;
    if (typeof o == "number" && !Number.isNaN(o) && Number.isFinite(o))
      return n;
    const i = typeof o == "number" ? Number.isNaN(o) ? "NaN" : Number.isFinite(o) ? void 0 : String(o) : void 0;
    return n.issues.push({
      expected: "number",
      code: "invalid_type",
      input: o,
      inst: e,
      ...i ? { received: i } : {}
    }), n;
  };
}), ti = /* @__PURE__ */ l("$ZodNumberFormat", (e, t) => {
  uo.init(e, t), un.init(e, t);
}), ni = /* @__PURE__ */ l("$ZodBoolean", (e, t) => {
  $.init(e, t), e._zod.pattern = oo, e._zod.parse = (n, r) => {
    if (t.coerce)
      try {
        n.value = !!n.value;
      } catch {
      }
    const o = n.value;
    return typeof o == "boolean" || n.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input: o,
      inst: e
    }), n;
  };
}), ri = /* @__PURE__ */ l("$ZodUnknown", (e, t) => {
  $.init(e, t), e._zod.parse = (n) => n;
}), oi = /* @__PURE__ */ l("$ZodNever", (e, t) => {
  $.init(e, t), e._zod.parse = (n, r) => (n.issues.push({
    expected: "never",
    code: "invalid_type",
    input: n.value,
    inst: e
  }), n);
});
function ii(e, t) {
  const n = ot(e._zod.def.checks);
  if (!n.length)
    return;
  const r = Math.min(...n.map((i) => i[0])), o = e._zod.parse;
  e._zod.parse = (i, s) => {
    const c = t(i.value);
    if (c > r && !s?.skipChecks && s?.direction !== "backward") {
      for (const [u, a] of ot(e._zod.def.checks))
        if (c > u && a._zod.def.when(i)) {
          const f = i.issues.length;
          return a._zod.check(i), i.issues[f].continue = !1, Ne(i.issues, f, e), i;
        }
    }
    return o(i, s);
  };
}
const si = (e) => Array.isArray(e) ? e.length : -1;
function ft(e, t, n) {
  e.issues.length && t.issues.push(...Vt(n, e.issues)), t.value[n] = e.value;
}
const ci = /* @__PURE__ */ l("$ZodArray", (e, t) => {
  $.init(e, t);
  const n = R.memoizer;
  n?.attach(e), e._zod.parse = (r, o) => {
    const i = r.value;
    if (!Array.isArray(i))
      return r.issues.push({
        expected: "array",
        code: "invalid_type",
        input: i,
        inst: e
      }), r;
    r.value = n ? n.alloc(e, r, Array(i.length), o) : Array(i.length);
    const s = [], c = o?.abortEarly;
    for (let u = 0; u < i.length; u++) {
      const a = i[u], f = t.element._zod.run({
        value: a,
        issues: []
      }, o);
      if (f instanceof Promise)
        s.push(f.then((d) => ft(d, r, u)));
      else if (ft(f, r, u), c && f.issues.length !== 0 && C(f))
        break;
    }
    return s.length ? Promise.all(s).then(() => r) : r;
  }, ii(e, si);
});
function ge(e, t, n, r, o, i) {
  const s = n in r, c = i === "optional";
  if (!(!s && c && o === "optional")) {
    if (e.issues.length) {
      if (o !== void 0 && c && !s)
        return;
      t.issues.push(...Vt(n, e.issues));
    }
    if (!s && o === void 0) {
      e.issues.length || t.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [n]
      });
      return;
    }
    e.value === void 0 ? (s || o === "defaulted" && !c) && (t.value[n] = void 0) : t.value[n] = e.value;
  }
}
const ui = [];
function an(e) {
  const t = Object.keys(e.shape), n = Object.getOwnPropertySymbols(e.shape), r = n.length ? n : ui, o = r.length ? [...t, ...r] : t;
  for (const s of o)
    if (!e.shape?.[s]?._zod?.traits?.has("$ZodType"))
      throw new Error(`Invalid element at key "${String(s)}": expected a Zod schema`);
  const i = Vn(e.shape);
  return {
    ...e,
    allKeys: o,
    symbolKeys: r,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(t),
    numKeys: t.length,
    optionalKeys: new Set(i)
  };
}
function fn(e, t, n, r, o, i, s) {
  const c = [], u = o.keySet, a = o.catchall._zod, f = a.def.type, d = a.optin, p = a.optout;
  let h = 0;
  for (const m in t) {
    if (s && n.issues.length !== h) {
      if (C(n, h))
        break;
      h = n.issues.length;
    }
    if (u.has(m))
      continue;
    if (m === "__proto__") {
      f === "never" && c.push(m);
      continue;
    }
    if (f === "never") {
      c.push(m);
      continue;
    }
    const v = a.run({ value: t[m], issues: [] }, r);
    v instanceof Promise ? e.push(v.then((g) => ge(g, n, m, t, d, p))) : ge(v, n, m, t, d, p);
  }
  return c.length && n.issues.push({
    code: "unrecognized_keys",
    keys: c,
    input: t,
    inst: i,
    // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
    continue: !0
  }), e.length ? Promise.all(e).then(() => n) : n;
}
const ai = /* @__PURE__ */ l("$ZodObject", (e, t) => {
  $.init(e, t);
  const n = Object.getOwnPropertyDescriptor(t, "shape"), r = n?.get ? n.get.raw : t.shape ?? {};
  if (r) {
    const a = () => {
      const f = { ...r };
      return Object.defineProperty(t, "shape", { value: f }), a.raw = f, f;
    };
    a.raw = r, Object.defineProperty(t, "shape", { get: a });
  }
  const o = Me(() => an(t));
  b(e, "propValues", (a) => {
    const f = a.def.shape, d = {};
    for (const p in f) {
      const h = f[p]._zod;
      if (h.values) {
        Object.prototype.hasOwnProperty.call(d, p) || K(d, p, /* @__PURE__ */ new Set());
        for (const m of h.values)
          d[p].add(m);
        h.optin !== void 0 && d[p].add(void 0);
      }
    }
    return d;
  });
  const i = he, s = t.catchall;
  let c;
  const u = R.memoizer;
  u?.attach(e), e._zod.parse = (a, f) => {
    c ?? (c = o.value);
    const d = a.value;
    if (!i(d))
      return a.issues.push({
        expected: "object",
        code: "invalid_type",
        input: d,
        inst: e
      }), a;
    a.value = u ? u.alloc(e, a, {}, f) : {};
    const p = [], h = c.shape, m = f?.abortEarly;
    let v = a.issues.length;
    for (const g of c.allKeys) {
      if (m && a.issues.length !== v) {
        if (C(a, v))
          break;
        v = a.issues.length;
      }
      if (g === "__proto__")
        continue;
      const y = h[g], T = y._zod.optin, Y = y._zod.optout, X = y._zod.run({ value: d[g], issues: [] }, f);
      X instanceof Promise ? p.push(X.then((Z) => ge(Z, a, g, d, T, Y))) : ge(X, a, g, d, T, Y);
    }
    return s ? fn(p, d, a, f, o.value, e, m === !0) : p.length ? Promise.all(p).then(() => a) : a;
  };
}), fi = /* @__PURE__ */ l("$ZodObjectJIT", (e, t) => {
  ai.init(e, t);
  const n = e._zod.parse, r = Me(() => an(t)), o = R.memoizer, i = (h) => {
    const m = r.value, v = m.symbolKeys, g = new yo(["payload", "ctx"], { shape: h, inst: e, memo: o, syms: v }), y = (Z) => `shape[${Z}]._zod.run({ value: input[${Z}], issues: [] }, ctx)`, T = (Z, w) => `
          let ${Z}_ab = false;
          for (let i = 0; i < ${Z}.issues.length; i++) {
            const iss = ${Z}.issues[i];
            iss.path = iss.path ? [${w}, ...iss.path] : [${w}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${Z}_ab = true;
          }
          if (${Z}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
    g.write("const input = payload.value;");
    const Y = /* @__PURE__ */ Object.create(null);
    let X = 0;
    for (const Z of m.allKeys)
      Y[Z] = `key_${X++}`;
    g.write(o ? "const newResult = memo.alloc(inst, payload, {}, ctx);" : "const newResult = {};");
    for (const Z of m.allKeys) {
      if (Z === "__proto__")
        continue;
      const w = Y[Z], j = typeof Z == "symbol" ? `syms[${v.indexOf(Z)}]` : Ln(Z), $e = `${j} in input`, et = h[Z], Oe = et?._zod?.optin, tt = Oe !== void 0, Cn = et?._zod?.optout === "optional";
      if (g.write(`const ${w} = ${y(j)};`), tt && Cn) {
        const Dn = Oe === "optional" ? `${w}_present` : `${w}.value !== undefined || ${w}_present`;
        g.write(`
        const ${w}_present = ${$e};
        if (!${w}.issues.length || ${w}_present) {
          if (${w}.issues.length) {${T(w, j)}
          }

          if (${Dn}) {
            newResult[${j}] = ${w}.value;
          }
        }

      `);
      } else tt ? (g.write(`
        if (${w}.issues.length) {${T(w, j)}
        }
      `), Oe === "defaulted" ? g.write(`newResult[${j}] = ${w}.value;`) : g.write(`
        if (${w}.value !== undefined || ${$e}) {
          newResult[${j}] = ${w}.value;
        }
      `)) : g.write(`
        const ${w}_present = ${$e};
        if (${w}.issues.length) {${T(w, j)}
        }
        if (!${w}_present && !${w}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${j}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${w}_present) {
          newResult[${j}] = ${w}.value;
        }

      `);
    }
    return g.write("payload.value = newResult;"), g.write("return payload;"), g.compile();
  };
  let s;
  const c = he, u = !R.jitless, f = u && Kn.value, d = t.catchall;
  let p;
  e._zod.parse = (h, m) => {
    p ?? (p = r.value);
    const v = h.value;
    return c(v) ? u && f && m?.async === !1 && m.jitless !== !0 ? (s || (s = i(t.shape)), h = s(h, m), d ? fn([], v, h, m, p, e, m?.abortEarly === !0) : h) : n(h, m) : (h.issues.push({
      expected: "object",
      code: "invalid_type",
      input: v,
      inst: e
    }), h);
  };
});
function lt(e, t, n, r) {
  for (const i of e)
    if (i.issues.length === 0)
      return t.value = i.value, t;
  const o = e.filter((i) => !C(i));
  return o.length === 1 ? (t.value = o[0].value, o[0]) : (t.issues.push({
    code: "invalid_union",
    input: t.value,
    inst: n,
    errors: e.map((i) => i.issues.map((s) => W(s, r, M())))
  }), t);
}
const li = /* @__PURE__ */ l("$ZodUnion", (e, t) => {
  $.init(e, t), b(e, "optin", (r) => r.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : r.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0), b(e, "optout", (r) => r.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0), b(e, "values", (r) => {
    if (r.def.options.every((o) => o._zod.values))
      return new Set(r.def.options.flatMap((o) => Array.from(o._zod.values)));
  }), b(e, "pattern", (r) => {
    if (r.def.options.every((o) => o._zod.pattern)) {
      const o = r.def.options.map((i) => i._zod.pattern);
      return new RegExp(`^(${o.map((i) => Le(i.source)).join("|")})$`);
    }
  });
  const n = t.options.length === 1 ? t.options[0]._zod.run : null;
  e._zod.parse = (r, o) => {
    if (n)
      return n(r, o);
    let i = !1;
    const s = [];
    for (const c of t.options) {
      const u = c._zod.run({
        value: r.value,
        issues: []
      }, o);
      if (u instanceof Promise)
        s.push(u), i = !0;
      else {
        if (u.issues.length === 0)
          return u;
        s.push(u);
      }
    }
    return i ? Promise.all(s).then((c) => lt(c, r, e, o)) : lt(s, r, e, o);
  };
}), di = /* @__PURE__ */ l("$ZodIntersection", (e, t) => {
  $.init(e, t), e._zod.parse = (n, r) => {
    const o = n.value, i = t.left._zod.run({ value: o, issues: [] }, r), s = t.right._zod.run({ value: o, issues: [] }, r);
    return i instanceof Promise || s instanceof Promise ? Promise.all([i, s]).then(([u, a]) => dt(n, u, a)) : dt(n, i, s);
  };
});
function Ce(e, t) {
  if (e === t)
    return { valid: !0, data: e };
  if (e instanceof Date && t instanceof Date && +e == +t)
    return { valid: !0, data: e };
  if (ie(e) && ie(t)) {
    const n = Object.keys(t), r = Object.keys(e).filter((i) => n.indexOf(i) !== -1), o = { ...e, ...t };
    Object.prototype.hasOwnProperty.call(o, "__proto__") && delete o.__proto__;
    for (const i of r) {
      if (i === "__proto__")
        continue;
      const s = Ce(e[i], t[i]);
      if (!s.valid)
        return {
          valid: !1,
          mergeErrorPath: [i, ...s.mergeErrorPath]
        };
      o[i] = s.data;
    }
    return { valid: !0, data: o };
  }
  if (Array.isArray(e) && Array.isArray(t)) {
    if (e.length !== t.length)
      return { valid: !1, mergeErrorPath: [] };
    const n = [];
    for (let r = 0; r < e.length; r++) {
      const o = e[r], i = t[r], s = Ce(o, i);
      if (!s.valid)
        return {
          valid: !1,
          mergeErrorPath: [r, ...s.mergeErrorPath]
        };
      n.push(s.data);
    }
    return { valid: !0, data: n };
  }
  return { valid: !1, mergeErrorPath: [] };
}
function dt(e, t, n) {
  const r = /* @__PURE__ */ new Map();
  let o;
  const i = /* @__PURE__ */ new Map(), s = (a, f) => {
    let d;
    if (a.code === "unrecognized_keys" && !a.path?.length)
      o ?? (o = a), d = a.keys;
    else if (a.code === "invalid_key" && a.origin === "record" && a.path?.length === 1) {
      const p = String(a.path[0]);
      i.has(p) || i.set(p, a), d = [p];
    } else
      return !1;
    for (const p of d)
      r.has(p) || r.set(p, {}), r.get(p)[f] = !0;
    return !0;
  };
  for (const a of t.issues)
    s(a, "l") || e.issues.push(a);
  for (const a of n.issues)
    s(a, "r") || e.issues.push(a);
  const c = [...r].filter(([, a]) => a.l && a.r).map(([a]) => a);
  if (c.length) {
    const a = o ? c.filter((f) => o.keys.includes(f)) : [];
    a.length && e.issues.push({ ...o, keys: a });
    for (const f of c)
      !a.includes(f) && i.has(f) && e.issues.push(i.get(f));
  }
  const u = Ce(t.value, n.value);
  if (!u.valid) {
    if (C(e))
      return e;
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(u.mergeErrorPath)}`);
  }
  return e.value = u.data, e;
}
const pi = /* @__PURE__ */ l("$ZodEnum", (e, t) => {
  $.init(e, t);
  const n = Te(t.entries), r = new Set(n);
  e._zod.values = r, b(e, "pattern", (o) => {
    const i = Te(o.def.entries).filter((s) => Bn.has(typeof s));
    return new RegExp(i.length ? `^(${i.map((s) => ye(s.toString())).join("|")})$` : "^[^\\s\\S]$");
  }), e._zod.parse = (o, i) => {
    const s = o.value;
    return r.has(s) || o.issues.push({
      code: "invalid_value",
      values: n,
      input: s,
      inst: e
    }), o;
  };
}), hi = /* @__PURE__ */ l("$ZodTransform", (e, t) => {
  $.init(e, t), e._zod.optin = "optional", R.memoizer?.guard(e), e._zod.parse = (n, r) => {
    if (r.direction === "backward")
      throw new qt(e.constructor.name);
    const o = t.transform(n.value, n);
    if (r.async)
      return (o instanceof Promise ? o : Promise.resolve(o)).then((s) => (n.value = s, n));
    if (o instanceof Promise)
      throw new L();
    return n.value = o, n;
  };
});
function pt(e, t) {
  return e.value = t.issues.length ? void 0 : t.value, e;
}
const ln = /* @__PURE__ */ l("$ZodOptional", (e, t) => {
  $.init(e, t), b(e, "optin", (n) => n.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional"), e._zod.optout = "optional", b(e, "values", (n) => {
    const r = n.def.innerType._zod.values;
    return r ? /* @__PURE__ */ new Set([...r, void 0]) : void 0;
  }), b(e, "pattern", (n) => {
    const r = n.def.innerType._zod.pattern;
    return r ? new RegExp(`^(${Le(r.source)})?$`) : void 0;
  }), e._zod.parse = (n, r) => {
    if (n.value === void 0) {
      if (t.innerType._zod.optin !== "defaulted")
        return n;
      const o = t.innerType._zod.run({ value: n.value, issues: [] }, r);
      return o instanceof Promise ? o.then((i) => pt(n, i)) : pt(n, o);
    }
    return t.innerType._zod.run(n, r);
  };
}), mi = /* @__PURE__ */ l("$ZodExactOptional", (e, t) => {
  ln.init(e, t), b(e, "values", (n) => n.def.innerType._zod.values), b(e, "pattern", (n) => n.def.innerType._zod.pattern), e._zod.parse = (n, r) => t.innerType._zod.run(n, r);
}), _i = /* @__PURE__ */ l("$ZodNullable", (e, t) => {
  $.init(e, t), b(e, "optin", (n) => n.def.innerType._zod.optin), b(e, "optout", (n) => n.def.innerType._zod.optout), b(e, "pattern", (n) => {
    const r = n.def.innerType._zod.pattern;
    return r ? new RegExp(`^(${Le(r.source)}|null)$`) : void 0;
  }), b(e, "values", (n) => n.def.innerType._zod.values ? /* @__PURE__ */ new Set([...n.def.innerType._zod.values, null]) : void 0), e._zod.parse = (n, r) => n.value === null ? n : t.innerType._zod.run(n, r);
}), gi = /* @__PURE__ */ l("$ZodDefault", (e, t) => {
  $.init(e, t), e._zod.optin = "defaulted", b(e, "values", (n) => n.def.innerType._zod.values), e._zod.parse = (n, r) => {
    if (r.direction === "backward")
      return t.innerType._zod.run(n, r);
    if (n.value === void 0)
      return n.value = t.defaultValue, n;
    const o = t.innerType._zod.run(n, r);
    return o instanceof Promise ? o.then((i) => ht(i, t)) : ht(o, t);
  };
});
function ht(e, t) {
  return e.value === void 0 && (e.value = t.defaultValue), e;
}
const vi = /* @__PURE__ */ l("$ZodPrefault", (e, t) => {
  $.init(e, t), e._zod.optin = "defaulted", b(e, "values", (n) => n.def.innerType._zod.values), e._zod.parse = (n, r) => (r.direction === "backward" || n.value === void 0 && (n.value = t.defaultValue), t.innerType._zod.run(n, r));
}), bi = /* @__PURE__ */ l("$ZodNonOptional", (e, t) => {
  $.init(e, t), b(e, "values", (n) => {
    const r = n.def.innerType._zod.values;
    return r ? new Set([...r].filter((o) => o !== void 0)) : void 0;
  }), e._zod.parse = (n, r) => {
    const o = t.innerType._zod.run(n, r);
    return o instanceof Promise ? o.then((i) => mt(i, e)) : mt(o, e);
  };
});
function mt(e, t) {
  return !e.issues.length && e.value === void 0 && e.issues.push({
    code: "invalid_type",
    expected: "nonoptional",
    input: e.value,
    inst: t
  }), e;
}
function _t(e, t, n, r) {
  return t.issues.length ? (e.value = n.catchValue({
    ...t,
    value: e.value,
    error: {
      issues: t.issues.map((o) => W(o, r, M()))
    },
    input: e.value
  }), e) : (e.value = t.value, t.memo && (e.memo = !0), e);
}
const yi = /* @__PURE__ */ l("$ZodCatch", (e, t) => {
  $.init(e, t), b(e, "optin", (n) => n.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional"), b(e, "optout", (n) => n.def.innerType._zod.optout), b(e, "values", (n) => n.def.innerType._zod.values), e._zod.parse = (n, r) => {
    if (r.direction === "backward")
      return t.innerType._zod.run(n, r);
    const o = t.innerType._zod.run({ value: n.value, issues: [] }, r);
    return o instanceof Promise ? o.then((i) => _t(n, i, t, r)) : _t(n, o, t, r);
  };
}), wi = /* @__PURE__ */ l("$ZodPipe", (e, t) => {
  $.init(e, t), b(e, "values", (n) => n.def.in._zod.values), b(e, "optin", (n) => n.def.in._zod.optin), b(e, "optout", (n) => n.def.out._zod.optout), b(e, "propValues", (n) => n.def.in._zod.propValues), e._zod.parse = (n, r) => {
    if (r.direction === "backward") {
      const i = t.out._zod.run(n, r);
      return i instanceof Promise ? i.then((s) => ce(s, t.in, r)) : ce(i, t.in, r);
    }
    const o = t.in._zod.run(n, r);
    return o instanceof Promise ? o.then((i) => ce(i, t.out, r)) : ce(o, t.out, r);
  };
});
function ce(e, t, n) {
  return e.issues.some((r) => r.code !== "unrecognized_keys") ? (e.aborted = !0, e) : t._zod.run({ value: e.value, issues: e.issues }, n);
}
const zi = /* @__PURE__ */ l("$ZodReadonly", (e, t) => {
  $.init(e, t), b(e, "propValues", (n) => n.def.innerType._zod.propValues), b(e, "values", (n) => n.def.innerType._zod.values), b(e, "optin", (n) => n.def.innerType?._zod?.optin), b(e, "optout", (n) => n.def.innerType?._zod?.optout), e._zod.parse = (n, r) => {
    if (r.direction === "backward")
      return t.innerType._zod.run(n, r);
    const o = t.innerType._zod.run(n, r);
    return o instanceof Promise ? o.then(gt) : gt(o);
  };
});
function gt(e) {
  return e.memo || (e.value = Object.freeze(e.value)), e;
}
const ki = /* @__PURE__ */ l("$ZodCustom", (e, t) => {
  E.init(e, t), $.init(e, t), e._zod.parse = (n, r) => n, e._zod.check = (n) => {
    const r = n.value, o = t.fn(r);
    if (o instanceof Promise)
      return o.then((i) => vt(i, n, r, e));
    vt(o, n, r, e);
  };
});
function vt(e, t, n, r) {
  if (!e) {
    const o = {
      code: "custom",
      input: n,
      inst: r,
      // incorporates params.error into issue reporting
      path: [...r._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !r._zod.def.abort
      // params: inst._zod.def.params,
    };
    r._zod.def.params && (o.params = r._zod.def.params), t.issues.push(se(o));
  }
}
class $i extends Error {
  constructor() {
    super("Cannot parse a reference cycle that closes through a transform"), this.name = "ZodCyclicError";
  }
}
const De = "~memo", bt = [];
function dn(e) {
  return e !== null && typeof e == "object";
}
function Ee(e) {
  return e.map((t) => t.path ? { ...t, path: t.path.slice() } : { ...t });
}
const pn = /* @__PURE__ */ new WeakMap(), Q = 0, de = 1, re = 2;
function pe(e, t, n) {
  const r = pn.get(e);
  if (r !== void 0)
    return r ? re : Q;
  if (t.has(e))
    return re;
  t.add(e);
  let o = Q;
  const i = (f) => {
    if (o !== re && f?._zod) {
      const d = pe(f, t);
      d > o && (o = d);
    }
  }, s = (f, d) => {
    let p = Q;
    for (const h of Reflect.ownKeys(f)) {
      const m = Object.getOwnPropertyDescriptor(f, h);
      if (!m.enumerable)
        continue;
      const v = m.get ? de : m.value?._zod ? pe(m.value, t) : Q;
      v > p && (p = v);
    }
    return p;
  }, c = (f) => {
    f > o && (o = f);
  }, u = e._zod.def;
  switch (u.type) {
    case "object": {
      const f = xt(u);
      c(f ? s(f) : de), i(u.catchall);
      break;
    }
    case "array":
      i(u.element);
      break;
    case "tuple":
      for (const f of u.items)
        i(f);
      i(u.rest);
      break;
    case "record":
    case "map":
      i(u.keyType), i(u.valueType);
      break;
    case "set":
      i(u.valueType);
      break;
    case "union":
      for (const f of u.options)
        i(f);
      break;
    case "intersection":
      i(u.left), i(u.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      i(u.innerType);
      break;
    case "pipe":
      i(u.in), i(u.out);
      break;
    case "function":
      i(u.input), i(u.output);
      break;
    // `$ZodLazy` caches its inner on the def, so a resolved edge is followed exactly
    case "lazy": {
      const f = u._cachedInner ?? void 0;
      c(f ? pe(f, t) : de);
      break;
    }
    // a leaf by choice: `parts` are regex fragments, not data positions
    case "template_literal":
    // leaves
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default:
      for (const f in u) {
        const d = Object.getOwnPropertyDescriptor(u, f);
        if (!d || d.get)
          continue;
        const p = d.value;
        if (!(!p || typeof p != "object")) {
          if (p._zod)
            i(p);
          else if (Array.isArray(p))
            for (const h of p)
              i(h);
        }
      }
  }
  return t.delete(e), Oi(e, o);
}
function Oi(e, t) {
  return t !== de && pn.set(e, t === re), t;
}
function Zi(e, t) {
  let n = e.buckets.get(t);
  return n || (n = /* @__PURE__ */ new WeakMap(), e.buckets.set(t, n)), n;
}
let ue;
const ae = [], Si = {
  alloc(e, t, n) {
    const r = ue;
    if (!r)
      return n;
    ue = void 0;
    const o = { value: n, issues: null };
    return r.set(t.value, o), ae.push(o), n;
  },
  guard(e) {
    var t;
    (t = e._zod).deferred ?? (t.deferred = []), e._zod.deferred.push(() => {
      const n = e._zod.parse, r = (o, i) => {
        if (i.direction !== "backward" && Ei(i, o.value))
          throw new $i();
        return n(o, i);
      };
      e._zod.parse = r, e._zod.run === n && (e._zod.run = r);
    });
  },
  attach(e) {
    var t;
    let n, r = !1, o, i;
    (t = e._zod).deferred ?? (t.deferred = []), e._zod.deferred.push(() => {
      const s = e._zod.parse, c = (u, a) => {
        if (n === void 0) {
          const y = pe(e, /* @__PURE__ */ new Set());
          if (y === Q)
            return e._zod.parse = s, e._zod.run === c && (e._zod.run = s), s(u, a);
          y === re || r ? n = !0 : r = !0;
        }
        const f = u.value;
        if (!dn(f))
          return s(u, a);
        let d = a[De];
        d || (d = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 }, a[De] = d);
        let p;
        o === a ? p = i : (p = Zi(d, e), o = a, i = p);
        const h = p.get(f);
        if (h)
          return u.value = h.value, h.issues ? h.issues.length && u.issues.push(...Ee(h.issues)) : (u.memo = !0, d.backEdges ?? (d.backEdges = /* @__PURE__ */ new WeakSet()), d.backEdges.add(h.value)), u;
        ue = p;
        const m = ae.length, v = s(u, a);
        ue = void 0;
        const g = ae.length > m ? ae.pop() : void 0;
        return v instanceof Promise ? v.then((y) => (g && (g.issues = y.issues.length ? Ee(y.issues) : bt), y)) : (g && (g.issues = v.issues.length ? Ee(v.issues) : bt), v);
      };
      e._zod.parse = c, e._zod.run === s && (e._zod.run = c);
    });
  }
};
function Pi() {
  return Si;
}
function Ei(e, t) {
  const n = e[De]?.backEdges;
  return n !== void 0 && dn(t) && n.has(t);
}
const Ii = () => {
  const e = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function t(i) {
    return e[i] ?? null;
  }
  const n = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    currency_code: "currency code",
    credit_card: "credit card number",
    iban: "IBAN",
    jwt: "JWT",
    template_literal: "input"
  }, r = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  function o(i, s) {
    return i === "number" && typeof s == "number" && !Number.isFinite(s) ? String(s) : r[i] ?? i;
  }
  return (i) => {
    switch (i.code) {
      case "invalid_type": {
        const s = o(i.expected), c = nr(i.input), u = o(c, i.input);
        return `Invalid input: expected ${s}, received ${u}`;
      }
      case "invalid_value":
        return i.values.length === 1 ? `Invalid input: expected ${Jt(i.values[0])}` : `Invalid option: expected one of ${nt(i.values, "|")}`;
      case "too_big": {
        const s = i.exact ? "exactly " : i.inclusive ? "<=" : "<", c = t(i.origin);
        return c ? `Too big: expected ${i.origin ?? "value"} to have ${s}${i.maximum.toString()} ${c.unit ?? "elements"}` : `Too big: expected ${i.origin ?? "value"} to be ${s}${i.maximum.toString()}`;
      }
      case "too_small": {
        const s = i.exact ? "exactly " : i.inclusive ? ">=" : ">", c = t(i.origin);
        return c ? `Too small: expected ${i.origin} to have ${s}${i.minimum.toString()} ${c.unit}` : `Too small: expected ${i.origin} to be ${s}${i.minimum.toString()}`;
      }
      case "invalid_format": {
        const s = i;
        return s.format === "starts_with" ? `Invalid string: must start with "${s.prefix}"` : s.format === "ends_with" ? `Invalid string: must end with "${s.suffix}"` : s.format === "includes" ? `Invalid string: must include "${s.includes}"` : s.format === "regex" ? `Invalid string: must match pattern ${s.pattern}` : `Invalid ${n[s.format] ?? i.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${i.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${i.keys.length > 1 ? "s" : ""}: ${nt(i.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${i.origin}`;
      case "invalid_union":
        return i.options && Array.isArray(i.options) && i.options.length > 0 ? `Invalid discriminator value. Expected ${i.options.map((c) => `'${c}'`).join(" | ")}` : i.inclusive === !1 ? "Invalid input: more than one option matched" : "Invalid input";
      case "invalid_element":
        return `Invalid value in ${i.origin}`;
      default:
        return "Invalid input";
    }
  };
};
function Ai() {
  return {
    localeError: Ii()
  };
}
var yt;
class Ti {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap(), this._idmap = /* @__PURE__ */ new Map();
  }
  add(t, ...n) {
    const r = n[0];
    return this._map.set(t, r), r && typeof r == "object" && "id" in r && this._idmap.set(r.id, t), this;
  }
  clear() {
    return this._map = /* @__PURE__ */ new WeakMap(), this._idmap = /* @__PURE__ */ new Map(), this;
  }
  remove(t) {
    const n = this._map.get(t);
    return n && typeof n == "object" && "id" in n && this._idmap.delete(n.id), this._map.delete(t), this;
  }
  get(t) {
    const n = t._zod.parent;
    if (n) {
      const r = { ...this.get(n) ?? {} };
      delete r.id;
      const o = { ...r, ...this._map.get(t) };
      return Object.keys(o).length ? o : void 0;
    }
    return this._map.get(t);
  }
  has(t) {
    return this._map.has(t);
  }
}
function ji() {
  return new Ti();
}
(yt = globalThis).__zod_globalRegistry ?? (yt.__zod_globalRegistry = ji());
const ee = globalThis.__zod_globalRegistry;
function hn(e) {
  return e.checks && (e.checks = [...e.checks]), e;
}
// @__NO_SIDE_EFFECTS__
function Ni(e, t) {
  return new e(hn({ type: "string", ..._(t) }));
}
// @__NO_SIDE_EFFECTS__
function Ri(e, t) {
  return new e({
    type: "string",
    format: "email",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Ci(e, t) {
  return new e({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Di(e, t) {
  return new e({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function xi(e, t) {
  return new e({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: !1,
    version: "v4",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Fi(e, t) {
  return new e({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: !1,
    version: "v6",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Ui(e, t) {
  return new e({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: !1,
    version: "v7",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function mn(e, t) {
  return new e({
    type: "string",
    format: "url",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Mi(e, t) {
  return new e({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Li(e, t) {
  return new e({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Ji(e, t) {
  return new e({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Ki(e, t) {
  return new e({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Bi(e, t) {
  return new e({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Vi(e, t) {
  return new e({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Wi(e, t) {
  return new e({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Gi(e, t) {
  return new e({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function qi(e, t) {
  return new e({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Yi(e, t) {
  return new e({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Xi(e, t) {
  return new e({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Hi(e, t) {
  return new e({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function Qi(e, t) {
  return new e({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function es(e, t) {
  return new e({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function ts(e, t) {
  return new e({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: !1,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function ns(e, t) {
  return new e({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: !1,
    local: !1,
    precision: null,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function rs(e, t) {
  return new e({
    type: "string",
    format: "date",
    check: "string_format",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function os(e, t) {
  return new e({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function is(e, t) {
  return new e({
    type: "string",
    format: "duration",
    check: "string_format",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function ss(e, t) {
  return new e(hn({ type: "number", checks: [], ..._(t) }));
}
// @__NO_SIDE_EFFECTS__
function cs(e, t) {
  return new e({
    type: "number",
    check: "number_format",
    abort: !1,
    format: "safeint",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function us(e, t) {
  return new e({
    type: "boolean",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function as(e) {
  return new e({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function fs(e, t) {
  return new e({
    type: "never",
    ..._(t)
  });
}
// @__NO_SIDE_EFFECTS__
function wt(e, t) {
  return new Ht({
    check: "less_than",
    ..._(t),
    value: e,
    inclusive: !1
  });
}
// @__NO_SIDE_EFFECTS__
function Ie(e, t) {
  return new Ht({
    check: "less_than",
    ..._(t),
    value: e,
    inclusive: !0
  });
}
// @__NO_SIDE_EFFECTS__
function zt(e, t) {
  return new Qt({
    check: "greater_than",
    ..._(t),
    value: e,
    inclusive: !1
  });
}
// @__NO_SIDE_EFFECTS__
function Ae(e, t) {
  return new Qt({
    check: "greater_than",
    ..._(t),
    value: e,
    inclusive: !0
  });
}
// @__NO_SIDE_EFFECTS__
function kt(e, t) {
  return new co({
    check: "multiple_of",
    ..._(t),
    value: e
  });
}
// @__NO_SIDE_EFFECTS__
function _n(e, t) {
  return new ao({
    check: "max_length",
    ..._(t),
    maximum: e
  });
}
// @__NO_SIDE_EFFECTS__
function ve(e, t) {
  return new fo({
    check: "min_length",
    ..._(t),
    minimum: e
  });
}
// @__NO_SIDE_EFFECTS__
function gn(e, t) {
  return new lo({
    check: "length_equals",
    ..._(t),
    length: e
  });
}
// @__NO_SIDE_EFFECTS__
function ls(e, t) {
  return new po({
    check: "string_format",
    format: "regex",
    ..._(t),
    pattern: e
  });
}
// @__NO_SIDE_EFFECTS__
function ds(e) {
  return new ho({
    check: "string_format",
    format: "lowercase",
    ..._(e)
  });
}
// @__NO_SIDE_EFFECTS__
function ps(e) {
  return new mo({
    check: "string_format",
    format: "uppercase",
    ..._(e)
  });
}
// @__NO_SIDE_EFFECTS__
function hs(e, t) {
  return new _o({
    check: "string_format",
    format: "includes",
    ..._(t),
    includes: e
  });
}
// @__NO_SIDE_EFFECTS__
function ms(e, t) {
  return new go({
    check: "string_format",
    format: "starts_with",
    ..._(t),
    prefix: e
  });
}
// @__NO_SIDE_EFFECTS__
function _s(e, t) {
  return new vo({
    check: "string_format",
    format: "ends_with",
    ..._(t),
    suffix: e
  });
}
// @__NO_SIDE_EFFECTS__
function G(e) {
  return new bo({
    check: "overwrite",
    tx: e
  });
}
// @__NO_SIDE_EFFECTS__
function gs(e) {
  return /* @__PURE__ */ G((t) => t.normalize(e));
}
// @__NO_SIDE_EFFECTS__
function vs() {
  return /* @__PURE__ */ G((e) => e.trim());
}
// @__NO_SIDE_EFFECTS__
function bs() {
  return /* @__PURE__ */ G((e) => e.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function ys() {
  return /* @__PURE__ */ G((e) => e.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function ws() {
  return /* @__PURE__ */ G((e) => Jn(e));
}
// @__NO_SIDE_EFFECTS__
function zs(e, t, n) {
  return new e({
    type: "array",
    element: t,
    // get element() {
    //   return element;
    // },
    ..._(n)
  });
}
// @__NO_SIDE_EFFECTS__
function ks(e, t, n) {
  return new e({
    type: "custom",
    check: "custom",
    fn: t,
    ..._(n)
  });
}
// @__NO_SIDE_EFFECTS__
function $s(e, t) {
  const n = /* @__PURE__ */ Os((r) => (r.addIssue = (o) => {
    if (typeof o == "string")
      r.issues.push(se(o, r.value, n._zod.def));
    else {
      const i = o;
      i.fatal && (i.continue = !1), i.code ?? (i.code = "custom"), "input" in i || (i.input = r.value), i.inst ?? (i.inst = n), i.continue ?? (i.continue = !n._zod.def.abort), r.issues.push(se(i));
    }
  }, e(r.value, r)), t);
  return n;
}
// @__NO_SIDE_EFFECTS__
function Os(e, t) {
  const n = new E({
    check: "custom",
    ..._(t)
  });
  return n._zod.check = e, n;
}
function oe(e, ...t) {
  for (const n of t)
    for (const r of Reflect.ownKeys(n))
      Object.prototype.propertyIsEnumerable.call(n, r) && K(e, r, n[r]);
  return e;
}
function vn(e) {
  let t = e?.target ?? "draft-2020-12";
  return t === "draft-4" && (t = "draft-04"), t === "draft-7" && (t = "draft-07"), {
    processors: e.processors ?? {},
    metadataRegistry: e?.metadata ?? ee,
    target: t,
    unrepresentable: e?.unrepresentable ?? "throw",
    override: e?.override ?? (() => {
    }),
    io: e?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    sharedDefsExtractedFor: void 0,
    sharedEmitDoneFor: void 0,
    cycles: e?.cycles ?? "ref",
    reused: e?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: e?.external ?? void 0
  };
}
function q(e, t, n, r, o) {
  const i = typeof t.unrepresentable == "function" ? t.unrepresentable({ zodSchema: e, path: r.path, message: o }) : t.unrepresentable;
  if (i === "any")
    return !1;
  if (i === void 0 || i === "throw")
    throw new Error(o);
  return Object.assign(n, i), !0;
}
function S(e, t, n = { path: [], schemaPath: [] }) {
  var r;
  const o = e._zod.def, i = t.seen.get(e);
  if (i)
    return i.count++, n.schemaPath.includes(e) && (i.cycle = n.path), i.schema;
  const s = { schema: {}, count: 1, cycle: void 0, path: n.path };
  t.seen.set(e, s), t.sharedDefsExtractedFor = void 0, t.sharedEmitDoneFor = void 0;
  const c = e._zod.toJSONSchema?.();
  if (c)
    s.schema = c;
  else {
    const f = {
      ...n,
      schemaPath: [...n.schemaPath, e],
      path: n.path
    };
    if (e._zod.processJSONSchema)
      e._zod.processJSONSchema(t, s.schema, f);
    else {
      const p = s.schema, h = t.processors[o.type];
      if (!h)
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${o.type}`);
      h(e, t, p, f);
    }
    const d = e._zod.parent;
    d && (s.ref || (s.ref = d), S(d, t, f), t.seen.get(d).isParent = !0);
  }
  const u = t.metadataRegistry.get(e);
  return u && oe(s.schema, u), t.io === "input" && P(e) && (delete s.schema.examples, delete s.schema.default), t.io === "input" && "_prefault" in s.schema && ((r = s.schema).default ?? (r.default = s.schema._prefault)), delete s.schema._prefault, t.seen.get(e).schema;
}
function $t(e) {
  return e.replace(/~/g, "~0").replace(/\//g, "~1");
}
function bn(e, t) {
  const n = e.seen.get(t);
  if (!n)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (e.external && e.sharedDefsExtractedFor === e.external)
    return;
  const r = /* @__PURE__ */ new Map();
  for (const s of e.seen.entries()) {
    const c = e.metadataRegistry.get(s[0])?.id;
    if (c) {
      const u = r.get(c);
      if (u && u !== s[0])
        throw new Error(`Duplicate schema id "${c}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      r.set(c, s[0]);
    }
  }
  const o = (s) => {
    const c = e.target === "draft-2020-12" ? "$defs" : "definitions";
    if (e.external) {
      const d = e.external.registry.get(s[0])?.id, p = e.external.uri ?? ((m) => m);
      if (d)
        return { ref: p(d) };
      const h = s[1].defId ?? s[1].schema.id ?? `schema${e.counter++}`;
      return s[1].defId = h, { defId: h, ref: `${p("__shared")}#/${c}/${$t(h)}` };
    }
    const u = "#", a = `${u}/${c}/`;
    if (s[1] === n && !s[1].schema.id)
      return { ref: u };
    const f = s[1].schema.id ?? `__schema${e.counter++}`;
    return { defId: f, ref: a + $t(f) };
  }, i = (s) => {
    if (s[1].schema.$ref)
      return;
    const c = s[1], { ref: u, defId: a } = o(s);
    c.def = { ...c.schema }, a && (c.defId = a);
    const f = c.schema;
    for (const d in f)
      delete f[d];
    f.$ref = u;
  };
  if (e.cycles === "throw")
    for (const s of e.seen.entries()) {
      const c = s[1];
      if (c.cycle)
        throw new Error(`Cycle detected: #/${c.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
    }
  for (const s of e.seen.entries()) {
    const c = s[1];
    if (t === s[0]) {
      i(s);
      continue;
    }
    if (e.external) {
      const a = e.external.registry.get(s[0])?.id;
      if (t !== s[0] && a) {
        i(s);
        continue;
      }
    }
    if (e.metadataRegistry.get(s[0])?.id) {
      i(s);
      continue;
    }
    if (c.cycle) {
      i(s);
      continue;
    }
    c.count > 1 && e.reused === "ref" && i(s);
  }
  e.external && (e.sharedDefsExtractedFor = e.external);
}
function yn(e) {
  const t = e.anyOf;
  if (!Array.isArray(t) || t.length === 0 || e.type !== void 0)
    return;
  const n = [];
  for (const r of t) {
    if (!r || typeof r != "object")
      return;
    yn(r);
    const o = Object.keys(r);
    if (o.length !== 1 || o[0] !== "type")
      return;
    const i = r.type;
    for (const s of Array.isArray(i) ? i : [i]) {
      if (typeof s != "string")
        return;
      n.includes(s) || n.push(s);
    }
  }
  delete e.anyOf, e.type = n.length === 1 ? n[0] : n;
}
const wn = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]), Ot = ["oneOf", "anyOf"];
function Zt(e) {
  const t = e.additionalProperties;
  return t === void 0 || t === !1 || typeof t != "object" || t === null ? null : Object.keys(t).length ? t : null;
}
function xe(e) {
  const t = [];
  for (const i of e) {
    if (typeof i != "object" || i.type !== "object")
      return null;
    for (const s in i)
      if (!wn.has(s))
        return null;
    t.push(i);
  }
  const n = {}, r = /* @__PURE__ */ new Set();
  for (const i of t) {
    for (const s in i.properties) {
      if (Object.prototype.hasOwnProperty.call(n, s))
        continue;
      const c = [];
      for (const a of t) {
        const f = a.properties?.[s] ?? Zt(a);
        f != null && (c.some((d) => JSON.stringify(d) === JSON.stringify(f)) || c.push(f));
      }
      const u = c.length === 1 ? c[0] : xe(c) ?? { allOf: c };
      K(n, s, u);
    }
    for (const s of i.required ?? [])
      r.add(s);
  }
  const o = { type: "object", properties: n };
  if (r.size && (o.required = [...r]), t.every((i) => i.additionalProperties === !1))
    o.additionalProperties = !1;
  else {
    const i = [];
    for (const s of t) {
      const c = Zt(s);
      c && !i.some((u) => JSON.stringify(u) === JSON.stringify(c)) && i.push(c);
    }
    i.length === 1 ? o.additionalProperties = i[0] : i.length > 1 && (o.additionalProperties = { allOf: i });
  }
  return o;
}
function Zs(e) {
  const t = e.allOf;
  if (!Array.isArray(t) || t.length < 2)
    return;
  for (const o of wn)
    if (o in e)
      return;
  const n = t.filter((o) => Ot.some((i) => Array.isArray(o[i])));
  let r = null;
  if (!n.length)
    r = xe(t);
  else {
    const o = n[0], i = Ot.find((u) => Array.isArray(o[u]));
    if (Object.keys(o).length !== 1)
      return;
    const s = t.filter((u) => u !== o), c = o[i].map((u) => xe([...s, u]));
    if (c.some((u) => !u))
      return;
    r = { [i]: c };
  }
  r && (delete e.allOf, oe(e, r));
}
function zn(e, t) {
  const n = e.seen.get(t);
  if (!n)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const r = (c) => {
    const u = e.seen.get(c);
    if (u.ref === null)
      return;
    const a = u.def ?? u.schema, f = { ...a }, d = u.ref;
    if (u.ref = null, d) {
      r(d);
      const h = e.seen.get(d), m = h.schema;
      if (m.$ref && (e.target === "draft-07" || e.target === "draft-04" || e.target === "openapi-3.0") ? (a.allOf = a.allOf ?? [], a.allOf.push(m)) : oe(a, m), oe(a, f), c._zod.parent === d)
        for (const g in a)
          g === "$ref" || g === "allOf" || g in f || delete a[g];
      if (m.$ref && h.def)
        for (const g in a)
          g === "$ref" || g === "allOf" || g in h.def && JSON.stringify(a[g]) === JSON.stringify(h.def[g]) && delete a[g];
    }
    const p = c._zod.parent;
    if (p && p !== d) {
      r(p);
      const h = e.seen.get(p);
      if (h?.schema.$ref && (a.$ref = h.schema.$ref, h.def))
        for (const m in a)
          m === "$ref" || m === "allOf" || m in h.def && JSON.stringify(a[m]) === JSON.stringify(h.def[m]) && delete a[m];
    }
    e.override({
      zodSchema: c,
      jsonSchema: a,
      path: u.path ?? []
    });
  };
  if (!e.external || e.sharedEmitDoneFor !== e.external) {
    for (const c of [...e.seen.entries()].reverse())
      r(c[0]);
    if (e.target !== "openapi-3.0")
      for (const c of e.seen.entries())
        yn(c[1].def ?? c[1].schema);
    for (const c of e.deferred)
      c();
    if (e.intersections.length) {
      const c = /* @__PURE__ */ new Map();
      for (const u of e.seen.values())
        for (const a of [u.schema, u.def]) {
          const f = a?.allOf;
          if (!Array.isArray(f))
            continue;
          const d = c.get(f);
          d ? d.push(a) : c.set(f, [a]);
        }
      for (const u of e.intersections)
        for (const a of c.get(u) ?? [])
          Zs(a);
    }
  }
  const o = {};
  if (e.target === "draft-2020-12" ? o.$schema = "https://json-schema.org/draft/2020-12/schema" : e.target === "draft-07" ? o.$schema = "http://json-schema.org/draft-07/schema#" : e.target === "draft-04" ? o.$schema = "http://json-schema.org/draft-04/schema#" : e.target, e.external?.uri) {
    const c = e.external.registry.get(t)?.id;
    if (!c)
      throw new Error("Schema is missing an `id` property");
    o.$id = e.external.uri(c);
  }
  oe(o, n.defId ? n.schema : n.def ?? n.schema);
  const i = e.metadataRegistry.get(t)?.id;
  i !== void 0 && o.id === i && delete o.id;
  const s = e.external?.defs ?? {};
  if (!e.external || e.sharedEmitDoneFor !== e.external)
    for (const c of e.seen.entries()) {
      const u = c[1];
      u.def && u.defId && (u.def.id === u.defId && delete u.def.id, K(s, u.defId, u.def));
    }
  e.external && (e.sharedEmitDoneFor = e.external), e.external || Object.keys(s).length > 0 && (e.target === "draft-2020-12" ? o.$defs = s : o.definitions = s);
  try {
    const c = JSON.parse(JSON.stringify(o));
    return Object.defineProperty(c, "~standard", {
      value: {
        ...t["~standard"],
        jsonSchema: {
          input: be(t, "input", e.processors),
          output: be(t, "output", e.processors)
        }
      },
      enumerable: !1,
      writable: !1
    }), c;
  } catch {
    throw new Error("Error converting schema to JSON.");
  }
}
function P(e, t) {
  const n = t ?? { seen: /* @__PURE__ */ new Set() };
  if (n.seen.has(e))
    return !1;
  n.seen.add(e);
  const r = e._zod.def;
  if (r.type === "transform")
    return !0;
  if (r.type === "array")
    return P(r.element, n);
  if (r.type === "set")
    return P(r.valueType, n);
  if (r.type === "lazy")
    return P(r.getter(), n);
  if (r.type === "promise" || r.type === "optional" || r.type === "nonoptional" || r.type === "nullable" || r.type === "readonly" || r.type === "default" || r.type === "prefault" || r.type === "catch")
    return P(r.innerType, n);
  if (r.type === "intersection")
    return P(r.left, n) || P(r.right, n);
  if (r.type === "record" || r.type === "map")
    return P(r.keyType, n) || P(r.valueType, n);
  if (r.type === "pipe")
    return e._zod.traits.has("$ZodCodec") ? !0 : P(r.in, n) || P(r.out, n);
  if (r.type === "object") {
    for (const o in r.shape)
      if (P(r.shape[o], n))
        return !0;
    return !1;
  }
  if (r.type === "union") {
    for (const o of r.options)
      if (P(o, n))
        return !0;
    return !1;
  }
  if (r.type === "tuple") {
    for (const o of r.items)
      if (P(o, n))
        return !0;
    return !!(r.rest && P(r.rest, n));
  }
  return !1;
}
const Ss = (e, t = {}) => (n) => {
  const r = vn({ ...n, processors: t });
  return S(e, r), bn(r, e), zn(r, e);
}, be = (e, t, n = {}) => (r) => {
  const { libraryOptions: o, target: i } = r ?? {}, s = vn({ ...o ?? {}, target: i, io: t, processors: n });
  return S(e, s), bn(s, e), zn(s, e);
}, B = (e, t, n) => {
  (e[t] === void 0 || n > e[t]) && (e[t] = n);
}, V = (e, t, n) => {
  (e[t] === void 0 || n < e[t]) && (e[t] = n);
}, St = (e, t) => {
  B(e, "minimum", t), V(e, "maximum", t);
}, kn = (e, t) => {
  e.multipleOf ?? (e.multipleOf = []), e.multipleOf.includes(t) || e.multipleOf.push(t);
}, $n = (e, t) => {
  e.patterns ?? (e.patterns = /* @__PURE__ */ new Set()), e.patterns.add(t);
}, On = (e, t) => {
  e.mime = e.mime ? e.mime.filter((n) => t.includes(n)) : [...t];
}, Zn = (e, t) => {
  e.format = t, t.includes("int") && (e.isInt = !0);
}, Pt = (e, t) => B(e, "minimum", t.minimum), Et = (e, t) => V(e, "maximum", t.maximum), It = (e) => (t, n) => {
  Zn(t, n.format);
  const [r, o] = e[n.format];
  B(t, "minimum", r), V(t, "maximum", o);
}, Ps = {
  greater_than: (e, t) => B(e, t.inclusive ? "minimum" : "exclusiveMinimum", t.value),
  less_than: (e, t) => V(e, t.inclusive ? "maximum" : "exclusiveMaximum", t.value),
  multiple_of: (e, t) => kn(e, t.value),
  number_format: It(Kt),
  bigint_format: It(Wn),
  min_length: Pt,
  max_length: Et,
  length_equals: (e, t) => St(e, t.length),
  min_size: Pt,
  max_size: Et,
  size_equals: (e, t) => St(e, t.size),
  string_format: (e, t) => {
    Zn(e, t.format), t.pattern && $n(e, t.pattern), (t.format === "base64" || t.format === "base64url") && (e.contentEncoding = t.format), (t.local || t.precision === -1) && (e.laxFormat = !0);
  },
  mime_type: (e, t) => On(e, t.mime)
};
function N(e) {
  const t = {}, n = e._zod.def, r = e._zod.traits.has("$ZodCheck") ? [e, ...n.checks ?? []] : n.checks ?? [];
  for (const i of r)
    Ps[i._zod.def.check]?.(t, i._zod.def);
  const o = e._zod.bag;
  o.minimum !== void 0 && B(t, "minimum", o.minimum), o.exclusiveMinimum !== void 0 && B(t, "exclusiveMinimum", o.exclusiveMinimum), o.maximum !== void 0 && V(t, "maximum", o.maximum), o.exclusiveMaximum !== void 0 && V(t, "exclusiveMaximum", o.exclusiveMaximum), o.multipleOf !== void 0 && kn(t, o.multipleOf), o.format !== void 0 && (t.format ?? (t.format = o.format), o.format.includes("int") && (t.isInt = !0)), o.mime && On(t, o.mime);
  for (const i of o.patterns ?? [])
    $n(t, i);
  return t;
}
const Es = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
}, Is = /* @__PURE__ */ new Map([
  [cn, Gr],
  [Xe, qr]
]), As = (e) => Is.get(e) ?? e, Ts = (e, t, n, r) => {
  const o = n;
  o.type = "string";
  const { minimum: i, maximum: s, format: c, patterns: u, contentEncoding: a, laxFormat: f } = N(e);
  if (typeof i == "number" && (o.minLength = i), typeof s == "number" && (o.maxLength = s), c && (o.format = Es[c] ?? c, o.format === "" && delete o.format, (c === "time" || f) && delete o.format), a && (o.contentEncoding = a), u && u.size > 0) {
    const d = [...u].map(As);
    d.length === 1 ? o.pattern = d[0].source : d.length > 1 && (o.allOf = [
      ...d.map((p) => ({
        ...t.target === "draft-07" || t.target === "draft-04" || t.target === "openapi-3.0" ? { type: "string" } : {},
        pattern: p.source
      }))
    ]);
  }
}, js = (e, t, n, r) => {
  const o = n, { minimum: i, maximum: s, multipleOf: c, exclusiveMaximum: u, exclusiveMinimum: a, isInt: f } = N(e);
  o.type = f ? "integer" : "number";
  const d = typeof a == "number" && a >= (i ?? Number.NEGATIVE_INFINITY), p = typeof u == "number" && u <= (s ?? Number.POSITIVE_INFINITY), h = t.target === "draft-04" || t.target === "openapi-3.0";
  if (d ? h ? (o.minimum = a, o.exclusiveMinimum = !0) : o.exclusiveMinimum = a : typeof i == "number" && (o.minimum = i), p ? h ? (o.maximum = u, o.exclusiveMaximum = !0) : o.exclusiveMaximum = u : typeof s == "number" && (o.maximum = s), c) {
    const m = /* @__PURE__ */ new Set();
    for (const y of c)
      Number.isFinite(y) && y !== 0 ? m.add(Math.abs(y)) : q(e, t, o, r, `A multipleOf divisor of ${y} cannot be represented in JSON Schema`);
    const [v, ...g] = m;
    v !== void 0 && (o.multipleOf = v), g.length && (o.allOf = [...o.allOf ?? [], ...g.map((y) => ({ multipleOf: y }))]);
  }
}, Ns = (e, t, n, r) => {
  n.type = "boolean";
}, Rs = (e, t, n, r) => {
  n.not = {};
}, Cs = (e, t, n, r) => {
}, Ds = (e, t, n, r) => {
  const o = e._zod.def, i = Te(o.entries);
  if (i.length === 0) {
    n.not = {};
    return;
  }
  i.every((s) => typeof s == "number") && (n.type = "number"), i.every((s) => typeof s == "string") && (n.type = "string"), n.enum = i;
}, xs = (e, t, n, r) => {
  q(e, t, n, r, "Custom types cannot be represented in JSON Schema");
}, Fs = (e, t, n, r) => {
  q(e, t, n, r, "Transforms cannot be represented in JSON Schema");
}, Us = (e, t, n, r) => {
  const o = n, i = e._zod.def, { minimum: s, maximum: c } = N(e);
  typeof s == "number" && (o.minItems = s), typeof c == "number" && (o.maxItems = c), o.type = "array", o.items = S(i.element, t, {
    ...r,
    path: [...r.path, "items"]
  });
};
function Fe(e) {
  const t = e._zod.def;
  return t.type === "pipe" && t.in._zod.traits.has("$ZodTransform") ? Fe(t.out) : t.type === "catch" ? Fe(t.innerType) : e._zod.optin;
}
const Ms = (e, t, n, r) => {
  const o = n, i = e._zod.def, s = i.shape;
  if (Object.getOwnPropertySymbols(s).length && q(e, t, o, r, "Symbol keys cannot be represented in JSON Schema"))
    return;
  o.type = "object", o.properties = {};
  for (const a in s)
    K(o.properties, a, S(s[a], t, {
      ...r,
      path: [...r.path, "properties", a]
    }));
  const u = [];
  for (const a of Object.keys(s)) {
    const f = i.shape[a];
    (t.io === "input" ? Fe(f) === void 0 : f._zod.optout === void 0) && u.push(a);
  }
  u.length > 0 && (o.required = u), i.catchall?._zod.def.type === "never" ? o.additionalProperties = !1 : i.catchall ? i.catchall && (o.additionalProperties = S(i.catchall, t, {
    ...r,
    path: [...r.path, "additionalProperties"]
  })) : t.io === "output" && (o.additionalProperties = !1);
}, Ls = (e, t, n, r) => {
  const o = e._zod.def, i = o.inclusive === !1, s = o.options.map((c, u) => S(c, t, {
    ...r,
    path: [...r.path, i ? "oneOf" : "anyOf", u]
  }));
  i ? n.oneOf = s : n.anyOf = s;
}, Js = (e, t, n, r) => {
  const o = e._zod.def, i = S(o.left, t, {
    ...r,
    path: [...r.path, "allOf", 0]
  }), s = S(o.right, t, {
    ...r,
    path: [...r.path, "allOf", 1]
  }), c = (a) => "allOf" in a && Object.keys(a).length === 1, u = [
    ...c(i) ? i.allOf : [i],
    ...c(s) ? s.allOf : [s]
  ];
  n.allOf = u, t.intersections.push(u);
}, Ks = (e, t, n, r) => {
  const o = e._zod.def, i = S(o.innerType, t, r), s = t.seen.get(e);
  t.target === "openapi-3.0" ? (s.ref = o.innerType, n.nullable = !0) : n.anyOf = [i, { type: "null" }];
}, Bs = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  i.ref = o.innerType;
}, He = /* @__PURE__ */ Symbol();
function Sn(e, t, n, r, o) {
  let i = !1;
  const s = JSON.stringify(e, (c, u) => typeof u != "bigint" ? u : (i = !0, null));
  return i ? (q(t, n, r, o, "BigInt defaults cannot be represented in JSON Schema"), He) : JSON.parse(s);
}
const Vs = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  i.ref = o.innerType;
  const s = Sn(o.defaultValue, e, t, n, r);
  s !== He && (n.default = s);
}, Ws = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  if (i.ref = o.innerType, t.io !== "input")
    return;
  const s = Sn(o.defaultValue, e, t, n, r);
  s !== He && (n._prefault = s);
}, Gs = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  i.ref = o.innerType;
  let s;
  try {
    s = o.catchValue(void 0);
  } catch {
    q(e, t, n, r, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  n.default = s;
}, qs = (e, t, n, r) => {
  const o = e._zod.def, i = o.in._zod.traits.has("$ZodTransform"), s = t.io === "input" ? i ? o.out : o.in : o.out;
  S(s, t, r);
  const c = t.seen.get(e);
  c.ref = s;
}, Ys = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  i.ref = o.innerType, n.readOnly = !0;
}, Pn = (e, t, n, r) => {
  const o = e._zod.def;
  S(o.innerType, t, r);
  const i = t.seen.get(e);
  i.ref = o.innerType;
}, At = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function fe(e, t, n) {
  Object.defineProperty(e, t, {
    configurable: !0,
    enumerable: !1,
    get() {
      const r = n(this);
      return Object.defineProperty(this, t, { value: r, configurable: !0, writable: !0 }), r;
    },
    set(r) {
      Object.defineProperty(this, t, { value: r, configurable: !0, writable: !0 });
    }
  });
}
const Xs = (e, t) => {
  mr.init(e, t), e.name = "ZodError";
  const n = Object.getPrototypeOf(e);
  At.has(n) || (At.add(n), fe(n, "format", (r) => (o) => vr(r, o)), fe(n, "flatten", (r) => (o) => gr(r, o)), fe(n, "addIssue", (r) => (o) => {
    r.issues.push(o), r.message = JSON.stringify(r.issues, je, 2);
  }), fe(n, "addIssues", (r) => (o) => {
    r.issues.push(...o), r.message = JSON.stringify(r.issues, je, 2);
  }), Object.defineProperty(n, "isEmpty", {
    configurable: !0,
    enumerable: !1,
    get() {
      return this.issues.length === 0;
    }
  }));
}, A = /* @__PURE__ */ l("ZodError", Xs, void 0, {
  Parent: Error
}), Hs = /* @__PURE__ */ Be(A), Qs = /* @__PURE__ */ Ve(A), ec = /* @__PURE__ */ We(A), tc = /* @__PURE__ */ Ge(A), nc = /* @__PURE__ */ $r(A), rc = /* @__PURE__ */ Or(A), oc = /* @__PURE__ */ Zr(A), ic = /* @__PURE__ */ Sr(A), sc = /* @__PURE__ */ Pr(A), cc = /* @__PURE__ */ Er(A), uc = /* @__PURE__ */ Ir(A), ac = /* @__PURE__ */ Ar(A);
function fc() {
  R.localeError || M(Ai());
}
function Qe() {
  R.memoizer || M({ memoizer: Pi() });
}
const O = /* @__PURE__ */ l("ZodType", (e, t) => (fc(), $.init(e, t), e.def = t, e.type = t.type, e), {
  check(...e) {
    const t = this.def;
    return this.clone(I(t, {
      checks: [
        ...t.checks ?? [],
        ...e.map((n) => typeof n == "function" ? { _zod: { check: n, def: { check: "custom" }, onattach: [] } } : n)
      ]
    }), { parent: !0 });
  },
  with(...e) {
    return this.check(...e);
  },
  clone(e, t) {
    return U(this, e, t);
  },
  brand() {
    return this;
  },
  register(e, t) {
    return e.add(this, t), this;
  },
  refine(e, t) {
    return this.check(uu(e, t));
  },
  superRefine(e, t) {
    return this.check(au(e, t));
  },
  overwrite(e) {
    return this.check(/* @__PURE__ */ G(e));
  },
  optional() {
    return Rt(this);
  },
  exactOptional() {
    return qc(this);
  },
  nullable() {
    return Ct(this);
  },
  nullish() {
    return Rt(Ct(this));
  },
  nonoptional(e) {
    return tu(this, e);
  },
  array() {
    return Mc(this);
  },
  or(e) {
    return Kc([this, e]);
  },
  and(e) {
    return Vc(this, e);
  },
  transform(e) {
    return Dt(this, Gc(e));
  },
  default(e) {
    return Hc(this, e);
  },
  prefault(e) {
    return eu(this, e);
  },
  catch(e) {
    return ru(this, e);
  },
  pipe(e) {
    return Dt(this, e);
  },
  readonly() {
    return su(this);
  },
  describe(e) {
    const t = this.clone();
    return ee.add(t, { description: e }), t;
  },
  meta(...e) {
    if (e.length === 0)
      return ee.get(this);
    const t = this.clone();
    return ee.add(t, e[0]), t;
  },
  isOptional() {
    return this.safeParse(void 0).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(e, ...t) {
    return t.length === 0 ? e(this) : e(this, ...t);
  },
  // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
  get "~standard"() {
    return Wt(this, "~standard", {
      ...tn(this),
      jsonSchema: {
        input: be(this, "input"),
        output: be(this, "output")
      }
    });
  },
  set "~standard"(e) {
    F(this, "~standard", e);
  },
  parse: function e(t, n) {
    return Hs(this, t, n, { callee: e });
  },
  parseAsync: async function e(t, n) {
    return await Qs(this, t, n, { callee: e });
  },
  safeParse(e, t) {
    return ec(this, e, t);
  },
  async safeParseAsync(e, t) {
    return tc(this, e, t);
  },
  // `spa` is an alias: same function object as `safeParseAsync`, as before.
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(e) {
    F(this, "spa", e);
  },
  validate(e, t) {
    return wr(this, e, t);
  },
  validateAsync(e, t) {
    return kr(this, e, t);
  },
  encode: function e(t, n) {
    return nc(this, t, n, { callee: e });
  },
  decode: function e(t, n) {
    return rc(this, t, n, { callee: e });
  },
  encodeAsync: async function e(t, n) {
    return await oc(this, t, n, { callee: e });
  },
  decodeAsync: async function e(t, n) {
    return await ic(this, t, n, { callee: e });
  },
  safeEncode(e, t) {
    return sc(this, e, t);
  },
  safeDecode(e, t) {
    return cc(this, e, t);
  },
  async safeEncodeAsync(e, t) {
    return uc(this, e, t);
  },
  async safeDecodeAsync(e, t) {
    return ac(this, e, t);
  },
  toJSONSchema(e) {
    return Ss(this, {})(e);
  },
  // Reads through to the registry on every access, so it must not cache.
  get description() {
    return ee.get(this)?.description;
  },
  // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
  get _def() {
    return this._zod.def;
  }
}), En = /* @__PURE__ */ l(
  "_ZodString",
  (e, t) => {
    Ye.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ts(e, n, r);
  },
  /* @__PURE__ */ Gt({
    format: (e) => N(e).format ?? null,
    minLength: (e) => N(e).minimum ?? null,
    maxLength: (e) => N(e).maximum ?? null
  }, {
    regex(...e) {
      return this.check(/* @__PURE__ */ ls(...e));
    },
    includes(...e) {
      return this.check(/* @__PURE__ */ hs(...e));
    },
    startsWith(...e) {
      return this.check(/* @__PURE__ */ ms(...e));
    },
    endsWith(...e) {
      return this.check(/* @__PURE__ */ _s(...e));
    },
    min(...e) {
      return this.check(/* @__PURE__ */ ve(...e));
    },
    max(...e) {
      return this.check(/* @__PURE__ */ _n(...e));
    },
    length(...e) {
      return this.check(/* @__PURE__ */ gn(...e));
    },
    nonempty(...e) {
      return this.check(/* @__PURE__ */ ve(1, ...e));
    },
    lowercase(e) {
      return this.check(/* @__PURE__ */ ds(e));
    },
    uppercase(e) {
      return this.check(/* @__PURE__ */ ps(e));
    },
    trim() {
      return this.check(/* @__PURE__ */ vs());
    },
    normalize(...e) {
      return this.check(/* @__PURE__ */ gs(...e));
    },
    toLowerCase() {
      return this.check(/* @__PURE__ */ bs());
    },
    toUpperCase() {
      return this.check(/* @__PURE__ */ ys());
    },
    slugify() {
      return this.check(/* @__PURE__ */ ws());
    }
  })
), lc = /* @__PURE__ */ l("ZodString", (e, t) => {
  Ye.init(e, t), En.init(e, t);
}, {
  email(e) {
    return this.check(/* @__PURE__ */ Ri(_c, e));
  },
  url(e) {
    return this.check(/* @__PURE__ */ mn(In, e));
  },
  jwt(e) {
    return this.check(/* @__PURE__ */ ts(jc, e));
  },
  emoji(e) {
    return this.check(/* @__PURE__ */ Mi(bc, e));
  },
  guid(e) {
    return this.check(/* @__PURE__ */ Ci(gc, e));
  },
  uuid(e) {
    return this.check(/* @__PURE__ */ Di(le, e));
  },
  uuidv4(e) {
    return this.check(/* @__PURE__ */ xi(le, e));
  },
  uuidv6(e) {
    return this.check(/* @__PURE__ */ Fi(le, e));
  },
  uuidv7(e) {
    return this.check(/* @__PURE__ */ Ui(le, e));
  },
  nanoid(e) {
    return this.check(/* @__PURE__ */ Li(yc, e));
  },
  cuid(e) {
    return this.check(/* @__PURE__ */ Ji(wc, e));
  },
  cuid2(e) {
    return this.check(/* @__PURE__ */ Ki(zc, e));
  },
  ulid(e) {
    return this.check(/* @__PURE__ */ Bi(kc, e));
  },
  base64(e) {
    return this.check(/* @__PURE__ */ Hi(Ic, e));
  },
  base64url(e) {
    return this.check(/* @__PURE__ */ Qi(Ac, e));
  },
  xid(e) {
    return this.check(/* @__PURE__ */ Vi($c, e));
  },
  ksuid(e) {
    return this.check(/* @__PURE__ */ Wi(Oc, e));
  },
  ipv4(e) {
    return this.check(/* @__PURE__ */ Gi(Zc, e));
  },
  ipv6(e) {
    return this.check(/* @__PURE__ */ qi(Sc, e));
  },
  cidrv4(e) {
    return this.check(/* @__PURE__ */ Yi(Pc, e));
  },
  cidrv6(e) {
    return this.check(/* @__PURE__ */ Xi(Ec, e));
  },
  e164(e) {
    return this.check(/* @__PURE__ */ es(Tc, e));
  },
  datetime(e) {
    return this.check(/* @__PURE__ */ ns(dc, e));
  },
  date(e) {
    return this.check(/* @__PURE__ */ rs(pc, e));
  },
  time(e) {
    return this.check(/* @__PURE__ */ os(hc, e));
  },
  duration(e) {
    return this.check(/* @__PURE__ */ is(mc, e));
  }
});
function te(e) {
  return /* @__PURE__ */ Ni(lc, e);
}
const k = /* @__PURE__ */ l("ZodStringFormat", (e, t) => {
  z.init(e, t), En.init(e, t);
}), dc = /* @__PURE__ */ l("ZodISODateTime", (e, t) => {
  Fo.init(e, t), k.init(e, t);
}), pc = /* @__PURE__ */ l("ZodISODate", (e, t) => {
  Uo.init(e, t), k.init(e, t);
}), hc = /* @__PURE__ */ l("ZodISOTime", (e, t) => {
  Mo.init(e, t), k.init(e, t);
}), mc = /* @__PURE__ */ l("ZodISODuration", (e, t) => {
  Lo.init(e, t), k.init(e, t);
}), _c = /* @__PURE__ */ l("ZodEmail", (e, t) => {
  Oo.init(e, t), k.init(e, t);
}), gc = /* @__PURE__ */ l("ZodGUID", (e, t) => {
  ko.init(e, t), k.init(e, t);
}), le = /* @__PURE__ */ l("ZodUUID", (e, t) => {
  $o.init(e, t), k.init(e, t);
}), In = /* @__PURE__ */ l("ZodURL", (e, t) => {
  Ao.init(e, t), k.init(e, t);
});
function vc(e) {
  return /* @__PURE__ */ mn(In, e);
}
const bc = /* @__PURE__ */ l("ZodEmoji", (e, t) => {
  To.init(e, t), k.init(e, t);
}), yc = /* @__PURE__ */ l("ZodNanoID", (e, t) => {
  jo.init(e, t), k.init(e, t);
}), wc = /* @__PURE__ */ l("ZodCUID", (e, t) => {
  No.init(e, t), k.init(e, t);
}), zc = /* @__PURE__ */ l("ZodCUID2", (e, t) => {
  Ro.init(e, t), k.init(e, t);
}), kc = /* @__PURE__ */ l("ZodULID", (e, t) => {
  Co.init(e, t), k.init(e, t);
}), $c = /* @__PURE__ */ l("ZodXID", (e, t) => {
  Do.init(e, t), k.init(e, t);
}), Oc = /* @__PURE__ */ l("ZodKSUID", (e, t) => {
  xo.init(e, t), k.init(e, t);
}), Zc = /* @__PURE__ */ l("ZodIPv4", (e, t) => {
  Jo.init(e, t), k.init(e, t);
}), Sc = /* @__PURE__ */ l("ZodIPv6", (e, t) => {
  Bo.init(e, t), k.init(e, t);
}), Pc = /* @__PURE__ */ l("ZodCIDRv4", (e, t) => {
  Vo.init(e, t), k.init(e, t);
}), Ec = /* @__PURE__ */ l("ZodCIDRv6", (e, t) => {
  Go.init(e, t), k.init(e, t);
}), Ic = /* @__PURE__ */ l("ZodBase64", (e, t) => {
  qo.init(e, t), k.init(e, t);
}), Ac = /* @__PURE__ */ l("ZodBase64URL", (e, t) => {
  Xo.init(e, t), k.init(e, t);
}), Tc = /* @__PURE__ */ l("ZodE164", (e, t) => {
  Ho.init(e, t), k.init(e, t);
}), jc = /* @__PURE__ */ l("ZodJWT", (e, t) => {
  ei.init(e, t), k.init(e, t);
}), An = /* @__PURE__ */ l(
  "ZodNumber",
  (e, t) => {
    un.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => js(e, n, r, o), e.isFinite = !0;
  },
  /* @__PURE__ */ Gt({
    minValue: (e) => {
      const { minimum: t, exclusiveMinimum: n } = N(e);
      return Math.max(t ?? Number.NEGATIVE_INFINITY, n ?? Number.NEGATIVE_INFINITY);
    },
    maxValue: (e) => {
      const { maximum: t, exclusiveMaximum: n } = N(e);
      return Math.min(t ?? Number.POSITIVE_INFINITY, n ?? Number.POSITIVE_INFINITY);
    },
    isInt: (e) => {
      const { isInt: t, multipleOf: n } = N(e);
      return !!t || !!n?.some(Number.isSafeInteger);
    },
    format: (e) => N(e).format ?? null
  }, {
    gt(e, t) {
      return this.check(/* @__PURE__ */ zt(e, t));
    },
    gte(e, t) {
      return this.check(/* @__PURE__ */ Ae(e, t));
    },
    min(e, t) {
      return this.check(/* @__PURE__ */ Ae(e, t));
    },
    lt(e, t) {
      return this.check(/* @__PURE__ */ wt(e, t));
    },
    lte(e, t) {
      return this.check(/* @__PURE__ */ Ie(e, t));
    },
    max(e, t) {
      return this.check(/* @__PURE__ */ Ie(e, t));
    },
    int(e) {
      return this.check(Tt(e));
    },
    safe(e) {
      return this.check(Tt(e));
    },
    positive(e) {
      return this.check(/* @__PURE__ */ zt(0, e));
    },
    nonnegative(e) {
      return this.check(/* @__PURE__ */ Ae(0, e));
    },
    negative(e) {
      return this.check(/* @__PURE__ */ wt(0, e));
    },
    nonpositive(e) {
      return this.check(/* @__PURE__ */ Ie(0, e));
    },
    multipleOf(e, t) {
      return this.check(/* @__PURE__ */ kt(e, t));
    },
    step(e, t) {
      return this.check(/* @__PURE__ */ kt(e, t));
    },
    finite() {
      return this;
    }
  })
);
function Nc(e) {
  return /* @__PURE__ */ ss(An, e);
}
const Rc = /* @__PURE__ */ l("ZodNumberFormat", (e, t) => {
  ti.init(e, t), An.init(e, t);
});
function Tt(e) {
  return /* @__PURE__ */ cs(Rc, e);
}
const Cc = /* @__PURE__ */ l("ZodBoolean", (e, t) => {
  ni.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ns(e, n, r);
});
function jt(e) {
  return /* @__PURE__ */ us(Cc, e);
}
const Dc = /* @__PURE__ */ l("ZodUnknown", (e, t) => {
  ri.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Cs();
});
function Nt() {
  return /* @__PURE__ */ as(Dc);
}
const xc = /* @__PURE__ */ l("ZodNever", (e, t) => {
  oi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Rs(e, n, r);
});
function Fc(e) {
  return /* @__PURE__ */ fs(xc, e);
}
const Uc = /* @__PURE__ */ l("ZodArray", (e, t) => {
  Qe(), ci.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Us(e, n, r, o), e.element = t.element;
}, {
  min(e, t) {
    return this.check(/* @__PURE__ */ ve(e, t));
  },
  nonempty(e) {
    return this.check(/* @__PURE__ */ ve(1, e));
  },
  max(e, t) {
    return this.check(/* @__PURE__ */ _n(e, t));
  },
  length(e, t) {
    return this.check(/* @__PURE__ */ gn(e, t));
  },
  unwrap() {
    return this.element;
  }
});
function Mc(e, t) {
  return /* @__PURE__ */ zs(Uc, e, t);
}
const Lc = /* @__PURE__ */ l("ZodObject", (e, t) => {
  Qe(), fi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ms(e, n, r, o), cr(e, "shape", (n) => n._zod.def.shape, !1);
}, {
  keyof() {
    return Tn(Object.keys(this._zod.def.shape));
  },
  catchall(e) {
    return this.clone(I(this._zod.def, { catchall: e }));
  },
  passthrough() {
    return this.clone(I(this._zod.def, { catchall: Nt() }));
  },
  loose() {
    return this.clone(I(this._zod.def, { catchall: Nt() }));
  },
  strict() {
    return this.clone(I(this._zod.def, { catchall: Fc() }));
  },
  strip() {
    return this.clone(I(this._zod.def, { catchall: void 0 }));
  },
  extend(e) {
    return Yn(this, e);
  },
  safeExtend(e) {
    return Xn(this, e);
  },
  merge(e) {
    return Hn(this, e);
  },
  pick(e) {
    return Gn(this, e);
  },
  omit(e) {
    return qn(this, e);
  },
  partial(...e) {
    return rt(jn, this, e[0]);
  },
  exactPartial(...e) {
    return rt(Nn, this, e[0], "exactPartial");
  },
  required(...e) {
    return Qn(Rn, this, e[0]);
  }
});
function ne(e, t) {
  const n = {
    type: "object",
    shape: e ?? {},
    ..._(t)
  };
  return new Lc(n);
}
const Jc = /* @__PURE__ */ l("ZodUnion", (e, t) => {
  li.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ls(e, n, r, o), e.options = t.options;
});
function Kc(e, t) {
  return new Jc({
    type: "union",
    options: e,
    ..._(t)
  });
}
const Bc = /* @__PURE__ */ l("ZodIntersection", (e, t) => {
  di.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Js(e, n, r, o);
});
function Vc(e, t) {
  return new Bc({
    type: "intersection",
    left: e,
    right: t
  });
}
const Ue = /* @__PURE__ */ l("ZodEnum", (e, t) => {
  pi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (r, o, i) => Ds(e, r, o), e.enum = t.entries, e.options = [...e._zod.values];
  const n = new Set(Object.keys(t.entries));
  e.extract = (r, o) => {
    const i = {};
    for (const s of r)
      if (n.has(s))
        i[s] = t.entries[s];
      else
        throw new Error(`Key ${s} not found in enum`);
    return new Ue({
      ...t,
      checks: [],
      ..._(o),
      entries: i
    });
  }, e.exclude = (r, o) => {
    const i = { ...t.entries };
    for (const s of r)
      if (n.has(s))
        delete i[s];
      else
        throw new Error(`Key ${s} not found in enum`);
    return new Ue({
      ...t,
      checks: [],
      ..._(o),
      entries: i
    });
  };
});
function Tn(e, t) {
  const n = Array.isArray(e) ? Object.fromEntries(e.map((r) => [r, r])) : e;
  return new Ue({
    type: "enum",
    entries: n,
    ..._(t)
  });
}
const Wc = /* @__PURE__ */ l("ZodTransform", (e, t) => {
  Qe(), hi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Fs(e, n, r, o), e._zod.parse = (n, r) => {
    if (r.direction === "backward")
      throw new qt(e.constructor.name);
    n.addIssue = (i) => {
      if (typeof i == "string")
        n.issues.push(se(i, n.value, t));
      else {
        const s = i;
        s.fatal && (s.continue = !1), s.code ?? (s.code = "custom"), "input" in s || (s.input = n.value), s.inst ?? (s.inst = e), n.issues.push(se(s));
      }
    };
    const o = t.transform(n.value, n);
    return o instanceof Promise ? o.then((i) => (n.value = i, n)) : (n.value = o, n);
  };
});
function Gc(e) {
  return new Wc({
    type: "transform",
    transform: e
  });
}
const jn = /* @__PURE__ */ l("ZodOptional", (e, t) => {
  ln.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Pn(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function Rt(e) {
  return new jn({
    type: "optional",
    innerType: e
  });
}
const Nn = /* @__PURE__ */ l("ZodExactOptional", (e, t) => {
  mi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Pn(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function qc(e) {
  return new Nn({
    type: "optional",
    innerType: e
  });
}
const Yc = /* @__PURE__ */ l("ZodNullable", (e, t) => {
  _i.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ks(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function Ct(e) {
  return new Yc({
    type: "nullable",
    innerType: e
  });
}
const Xc = /* @__PURE__ */ l("ZodDefault", (e, t) => {
  gi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Vs(e, n, r, o), e.unwrap = () => e._zod.def.innerType, e.removeDefault = e.unwrap;
});
function Hc(e, t) {
  return new Xc({
    type: "default",
    innerType: e,
    get defaultValue() {
      return typeof t == "function" ? t() : Lt(t);
    }
  });
}
const Qc = /* @__PURE__ */ l("ZodPrefault", (e, t) => {
  vi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ws(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function eu(e, t) {
  return new Qc({
    type: "prefault",
    innerType: e,
    get defaultValue() {
      return typeof t == "function" ? t() : Lt(t);
    }
  });
}
const Rn = /* @__PURE__ */ l("ZodNonOptional", (e, t) => {
  bi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Bs(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function tu(e, t) {
  return new Rn({
    type: "nonoptional",
    innerType: e,
    ..._(t)
  });
}
const nu = /* @__PURE__ */ l("ZodCatch", (e, t) => {
  yi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Gs(e, n, r, o), e.unwrap = () => e._zod.def.innerType, e.removeCatch = e.unwrap;
});
function ru(e, t) {
  return new nu({
    type: "catch",
    innerType: e,
    catchValue: typeof t == "function" ? t : ar(t)
  });
}
const ou = /* @__PURE__ */ l("ZodPipe", (e, t) => {
  wi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => qs(e, n, r, o), e.in = t.in, e.out = t.out;
});
function Dt(e, t) {
  return new ou({
    type: "pipe",
    in: e,
    out: t
    // ...util.normalizeParams(params),
  });
}
const iu = /* @__PURE__ */ l("ZodReadonly", (e, t) => {
  zi.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => Ys(e, n, r, o), e.unwrap = () => e._zod.def.innerType;
});
function su(e) {
  return new iu({
    type: "readonly",
    innerType: e
  });
}
const cu = /* @__PURE__ */ l("ZodCustom", (e, t) => {
  ki.init(e, t), O.init(e, t), e._zod.processJSONSchema = (n, r, o) => xs(e, n, r, o);
});
function uu(e, t = {}) {
  return /* @__PURE__ */ ks(cu, e, t);
}
function au(e, t) {
  return /* @__PURE__ */ $s(e, t);
}
const fu = ne({ login: te().min(1) }), lu = ne({
  number: Nc().int().positive(),
  html_url: vc(),
  title: te(),
  state: Tn(["open", "closed"]),
  draft: jt(),
  merged: jt(),
  mergeable_state: te().optional(),
  head: ne({ sha: te().regex(/^[0-9a-f]{40,64}$/i) }),
  base: ne({ repo: ne({ full_name: te().min(1) }) })
}), du = (e) => fu.parse(e), pu = (e) => lu.parse(e);
export {
  pu as parseGithubPullRequest,
  du as parseGithubViewer
};
