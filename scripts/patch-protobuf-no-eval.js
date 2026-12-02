// O Worker da Cloudflare proíbe Function() durante o pedido. O protobufjs
// gera encode/decode com Function(). Este patch troca isso por funções
// normais, senão /central-de-leads quebra com EvalError.
const fs = require("fs");
const path = require("path");

const typePath = path.join(__dirname, "..", "node_modules", "protobufjs", "src", "type.js");
const marker = "CW_PROTOBUF_NO_EVAL";

const helpers = `
/* ${marker}: encode/decode sem Function(), para o Worker da Cloudflare. */
var wireTypes = require("./types");

function noEvalConvertFrom(field, value) {
    field = field.resolve();
    var resolved = field.resolvedType;
    if (resolved) {
        if (resolved instanceof Enum)
            return typeof value === "number" || !Object.prototype.hasOwnProperty.call(resolved.values, value)
                ? value
                : resolved.values[value];
        return resolved.fromObject(value);
    }
    switch (field.type) {
        case "double":
        case "float":
            return Number(value);
        case "uint32":
        case "fixed32":
            return value >>> 0;
        case "int32":
        case "sint32":
        case "sfixed32":
            return value | 0;
        case "uint64":
        case "fixed64":
        case "int64":
        case "sint64":
        case "sfixed64": {
            var unsigned = field.type === "uint64" || field.type === "fixed64";
            if (util.Long)
                return util.Long.fromValue(value, unsigned);
            if (typeof value === "string")
                return parseInt(value, 10);
            if (typeof value === "number")
                return value;
            if (value && typeof value === "object")
                return new util.LongBits(value.low >>> 0, value.high >>> 0).toNumber(unsigned);
            return value;
        }
        case "bytes":
            if (typeof value === "string") {
                var buf = util.newBuffer(util.base64.length(value));
                util.base64.decode(value, buf, 0);
                return buf;
            }
            return value;
        case "string":
            return String(value);
        case "bool":
            return Boolean(value);
        default:
            return value;
    }
}

function noEvalFromObject(d, n) {
    if (d instanceof this.ctor)
        return d;
    if (!this.fieldsArray.length)
        return new this.ctor();
    if (!util.isObject(d))
        throw TypeError(this.fullName + ": object expected");
    if (n === undefined)
        n = 0;
    if (n > util.recursionLimit)
        throw Error("maximum nesting depth exceeded");
    var m = new this.ctor(),
        fields = this.fieldsArray;
    for (var i = 0; i < fields.length; ++i) {
        var field = fields[i].resolve(),
            name = field.name,
            value = d[name];
        if (field.map) {
            if (!value)
                continue;
            if (!util.isObject(value))
                throw TypeError(field.fullName + ": object expected");
            var map = {}, ks = Object.keys(value);
            for (var k = 0; k < ks.length; ++k) {
                if (ks[k] === "__proto__")
                    util.makeProp(map, ks[k]);
                else
                    map[ks[k]] = noEvalConvertFrom(field, value[ks[k]]);
            }
            m[name] = map;
        } else if (field.repeated) {
            if (!value)
                continue;
            if (!Array.isArray(value))
                throw TypeError(field.fullName + ": array expected");
            var arr = new Array(value.length);
            for (var j = 0; j < value.length; ++j)
                arr[j] = noEvalConvertFrom(field, value[j]);
            m[name] = arr;
        } else if (field.resolvedType instanceof Enum) {
            if (value !== undefined)
                m[name] = noEvalConvertFrom(field, value);
        } else if (value != null) {
            m[name] = noEvalConvertFrom(field, value);
        }
    }
    return m;
}

function noEvalConvertTo(field, value, o, q) {
    var resolved = field.resolvedType;
    if (resolved) {
        if (resolved instanceof Enum) {
            if (o.enums === String) {
                var named = resolved.valuesById[value];
                return named === undefined ? value : named;
            }
            return value;
        }
        return resolved.toObject(value, o, q + 1);
    }
    switch (field.type) {
        case "double":
        case "float":
            return o.json && !isFinite(value) ? String(value) : value;
        case "uint64":
        case "fixed64":
        case "int64":
        case "sint64":
        case "sfixed64": {
            var unsigned = field.type === "uint64" || field.type === "fixed64";
            if (typeof BigInt !== "undefined" && o.longs === BigInt)
                return typeof value === "number"
                    ? BigInt(value)
                    : util.Long.fromBits(value.low >>> 0, value.high >>> 0, unsigned).toBigInt();
            if (typeof value === "number")
                return o.longs === String ? String(value) : value;
            if (!value || typeof value !== "object")
                return value;
            if (o.longs === String)
                return util.Long.prototype.toString.call(value);
            if (o.longs === Number)
                return new util.LongBits(value.low >>> 0, value.high >>> 0).toNumber(unsigned);
            return value;
        }
        case "bytes":
            if (o.bytes === String)
                return util.base64.encode(value, 0, value.length);
            if (o.bytes === Array)
                return Array.prototype.slice.call(value);
            return value;
        default:
            return value;
    }
}

function noEvalToObject(m, o, q) {
    if (!o)
        o = {};
    if (q === undefined)
        q = 0;
    if (q > util.recursionLimit)
        throw Error("max depth exceeded");
    var d = {},
        fields = this.fieldsArray.slice().sort(util.compareFieldsById);
    var i, field, name, value, td, n;
    if (o.arrays || o.defaults) {
        for (i = 0; i < fields.length; ++i) {
            field = fields[i].resolve();
            if (field.repeated && !field.map && !field.partOf)
                d[field.name] = [];
        }
    }
    if (o.objects || o.defaults) {
        for (i = 0; i < fields.length; ++i) {
            field = fields[i].resolve();
            if (field.map && !field.partOf)
                d[field.name] = {};
        }
    }
    if (o.defaults) {
        for (i = 0; i < fields.length; ++i) {
            field = fields[i].resolve();
            if (field.repeated || field.map || field.partOf)
                continue;
            name = field.name;
            if (field.resolvedType instanceof Enum)
                d[name] = o.enums === String ? field.resolvedType.valuesById[field.typeDefault] : field.typeDefault;
            else if (field.long) {
                td = field.typeDefault;
                if (util.Long && td && typeof td === "object") {
                    n = new util.Long(td.low, td.high, td.unsigned);
                    d[name] = o.longs === String ? n.toString()
                        : o.longs === Number ? n.toNumber()
                        : typeof BigInt !== "undefined" && o.longs === BigInt ? n.toBigInt()
                        : n;
                } else
                    d[name] = o.longs === String ? String(td) : td;
            } else if (field.bytes)
                d[name] = o.bytes === String ? "" : o.bytes === Array ? [] : util.newBuffer(0);
            else
                d[name] = field.typeDefault;
        }
    }
    for (i = 0; i < fields.length; ++i) {
        field = fields[i].resolve();
        name = field.name;
        value = m[name];
        if (field.map) {
            if (!value)
                continue;
            var keys = Object.keys(value);
            if (!keys.length)
                continue;
            var out = {};
            for (var j = 0; j < keys.length; ++j) {
                if (keys[j] === "__proto__")
                    util.makeProp(out, keys[j]);
                else
                    out[keys[j]] = noEvalConvertTo(field, value[keys[j]], o, q);
            }
            d[name] = out;
        } else if (field.repeated) {
            if (!value || !value.length)
                continue;
            var arr = new Array(value.length);
            for (var k = 0; k < value.length; ++k)
                arr[k] = noEvalConvertTo(field, value[k], o, q);
            d[name] = arr;
        } else if (value != null && Object.prototype.hasOwnProperty.call(m, name)) {
            d[name] = noEvalConvertTo(field, value, o, q);
            if (field.partOf && o.oneofs)
                d[field.partOf.name] = name;
        }
    }
    return d;
}

function noEvalEncodeMessage(w, field, value, q) {
    if (field.delimited) {
        w.uint32((field.id << 3 | 3) >>> 0);
        field.resolvedType.encode(value, w, q + 1);
        w.uint32((field.id << 3 | 4) >>> 0);
        return w;
    }
    return field.resolvedType.encode(value, w.uint32((field.id << 3 | 2) >>> 0).fork(), q + 1).ldelim();
}

function noEvalEncode(m, w, q) {
    if (!w)
        w = Writer.create();
    if (q === undefined)
        q = 0;
    if (q > util.recursionLimit)
        throw Error("max depth exceeded");
    var fields = this.fieldsArray.slice().sort(util.compareFieldsById);
    for (var i = 0; i < fields.length; ++i) {
        var field = fields[i].resolve(),
            value = m[field.name],
            type = field.resolvedType instanceof Enum ? "int32" : field.type,
            wire = wireTypes.basic[type];
        if (field.map) {
            if (value == null)
                continue;
            var ks = Object.keys(value);
            for (var j = 0; j < ks.length; ++j) {
                w.uint32((field.id << 3 | 2) >>> 0).fork();
                w.uint32((1 << 3 | wireTypes.mapKey[field.keyType]) >>> 0)[field.keyType](ks[j]);
                if (wire === undefined)
                    field.resolvedType.encode(value[ks[j]], w.uint32((2 << 3 | 2) >>> 0).fork(), q + 1).ldelim();
                else
                    w.uint32((2 << 3 | wire) >>> 0)[type](value[ks[j]]);
                w.ldelim();
            }
        } else if (field.repeated) {
            if (value == null || !value.length)
                continue;
            if (field.packed && wireTypes.packed[type] !== undefined) {
                w.uint32((field.id << 3 | 2) >>> 0).fork();
                for (var p = 0; p < value.length; ++p)
                    w[type](value[p]);
                w.ldelim();
            } else {
                for (var r = 0; r < value.length; ++r) {
                    if (wire === undefined)
                        noEvalEncodeMessage(w, field, value[r], q);
                    else
                        w.uint32((field.id << 3 | wire) >>> 0)[type](value[r]);
                }
            }
        } else if (field.optional && (value == null || !Object.prototype.hasOwnProperty.call(m, field.name))) {
            continue;
        } else if (wire === undefined) {
            if (value != null)
                noEvalEncodeMessage(w, field, value, q);
        } else {
            w.uint32((field.id << 3 | wire) >>> 0)[type](value);
        }
    }
    return w;
}

function noEvalDecode(r, l, e, q) {
    if (!(r instanceof Reader))
        r = Reader.create(r);
    if (q === undefined)
        q = 0;
    if (q > util.recursionLimit)
        throw Error("max depth exceeded");
    var end = l === undefined ? r.len : r.pos + l,
        m = new this.ctor();
    while (r.pos < end) {
        var tag = r.uint32();
        if (tag === e)
            break;
        var id = tag >>> 3,
            wt = tag & 7,
            field = this.fieldsById[id];
        if (!field) {
            r.skipType(wt);
            continue;
        }
        field = field.resolve();
        var type = field.resolvedType instanceof Enum ? "int32" : field.type,
            wire = wireTypes.basic[type];
        if (field.map) {
            var mapEnd = r.uint32() + r.pos, key, val;
            while (r.pos < mapEnd) {
                var mt = r.uint32(), mid = mt >>> 3;
                if (mid === 1)
                    key = r[field.keyType]();
                else if (mid === 2) {
                    if (wire === undefined)
                        val = field.resolvedType.decode(r, r.uint32(), undefined, q + 1);
                    else
                        val = r[type]();
                } else
                    r.skipType(mt & 7);
            }
            if (!m[field.name])
                m[field.name] = {};
            if (key !== undefined)
                m[field.name][key] = val;
        } else if (field.repeated) {
            if (!m[field.name])
                m[field.name] = [];
            if (field.packed && wt === 2 && wireTypes.packed[type] !== undefined) {
                var packedEnd = r.uint32() + r.pos;
                while (r.pos < packedEnd)
                    m[field.name].push(r[type]());
            } else if (wire === undefined)
                m[field.name].push(field.resolvedType.decode(r, r.uint32(), undefined, q + 1));
            else
                m[field.name].push(r[type]());
        } else if (wire === undefined) {
            if (field.delimited && wt === 3)
                m[field.name] = field.resolvedType.decode(r, undefined, (field.id << 3 | 4) >>> 0, q + 1);
            else
                m[field.name] = field.resolvedType.decode(r, r.uint32(), undefined, q + 1);
        } else
            m[field.name] = r[type]();
    }
    return m;
}

function noEvalVerify(m, n) {
    if (typeof m !== "object" || m === null)
        return "object expected";
    if (n === undefined)
        n = 0;
    if (n > util.recursionLimit)
        return "max depth exceeded";
    var fields = this.fieldsArray;
    for (var i = 0; i < fields.length; ++i) {
        var field = fields[i].resolve(),
            value = m[field.name];
        if (field.required && value == null)
            return field.name + ": required";
        if (value == null || field.map || field.repeated || !field.resolvedType || field.resolvedType instanceof Enum)
            continue;
        var err = field.resolvedType.verify(value, n + 1);
        if (err)
            return field.name + "." + err;
    }
    return null;
}
`;

const generateConstructor = `Type.generateConstructor = function generateConstructor(mtype) {
    /* ${marker} */
    var fields = mtype.fieldsArray;
    return function finish() {
        return function TypeConstructor(p) {
            var i, field, ks, j;
            for (i = 0; i < fields.length; ++i) {
                field = fields[i];
                if (field.map)
                    this[field.name] = {};
                else if (field.repeated)
                    this[field.name] = [];
            }
            if (p) {
                ks = Object.keys(p);
                for (j = 0; j < ks.length; ++j)
                    if (p[ks[j]] != null && ks[j] !== "__proto__")
                        this[ks[j]] = p[ks[j]];
            }
        };
    };
};`;

const setup = `Type.prototype.setup = function setup() {
    /* ${marker} */
    var fullName = this.fullName;
    this.encode = noEvalEncode;
    this.decode = noEvalDecode;
    this.verify = noEvalVerify;
    this.fromObject = noEvalFromObject;
    this.toObject = noEvalToObject;

    var wrapper = wrappers[fullName];
    if (wrapper) {
        var originalThis = Object.create(this);
        originalThis.fromObject = this.fromObject;
        this.fromObject = wrapper.fromObject.bind(originalThis);
        originalThis.toObject = this.toObject;
        this.toObject = wrapper.toObject.bind(originalThis);
    }

    return this;
};`;

function replaceOnce(source, start, end, replacement, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from === -1 || to === -1) {
    console.error(`Não achei ${label} em protobufjs/src/type.js. O patch precisa da versão 7.6.6.`);
    process.exit(1);
  }
  return source.slice(0, from) + replacement + source.slice(to);
}

if (!fs.existsSync(typePath)) {
  console.error("protobufjs não está instalado. Rode npm install antes.");
  process.exit(1);
}

let source = fs.readFileSync(typePath, "utf8");
if (source.includes(marker)) {
  process.exit(0);
}

source = source.replace(
  '    wrappers  = require("./wrappers");\n',
  '    wrappers  = require("./wrappers");\n' + helpers + "\n",
);

source = replaceOnce(
  source,
  "Type.generateConstructor = function generateConstructor(mtype) {",
  "function clearCache(type) {",
  generateConstructor + "\n\n",
  "generateConstructor",
);

source = replaceOnce(
  source,
  "Type.prototype.setup = function setup() {",
  "/**\n * Encodes a message of this type.",
  setup + "\n\n",
  "setup",
);

fs.writeFileSync(typePath, source);
console.log("protobufjs sem Function() para o Worker.");
