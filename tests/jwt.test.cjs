const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({ TextDecoder, Uint8Array, atob });
vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'src', 'SimpleMcpClient.Web', 'wwwroot', 'jwt.js'), 'utf8'),
    context,
    { filename: 'jwt.js' }
);
const jwt = vm.runInContext('jwt', context);

function encode(value) {
    return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function token(payload = { sub: 'synthetic-user' }, header = { alg: 'RS256', typ: 'JWT' }, signature = '-_8A_w') {
    return `${encode(header)}.${encode(payload)}.${signature}`;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

function assertSafeError(input) {
    assert.throws(() => jwt.decode(input), error => {
        assert.equal(error.name, 'Error');
        assert.equal(typeof error.message, 'string');
        assert.match(error.message, /jwt|token|base64|utf.?8|json|segment|object|string/i);
        assert.ok(error.message.trim().length > 0);
        assert.ok(!error.message.includes('private-claim-marker'));
        assert.ok(!error.message.includes(encode({ sub: 'private-claim-marker' })));
        if (typeof input === 'string' && input.trim().length > 12) {
            assert.ok(!error.message.includes(input.trim()));
        }
        return true;
    });
}

test('decode preserves Unicode objects, nested claims, raw token, and binary signature', () => {
    const header = { alg: 'RS256', typ: 'JWT', kid: 'clé-🔑' };
    const payload = {
        sub: '사용자',
        name: 'Zoë 東京 😀',
        roles: ['reader', 'éditeur'],
        details: { enabled: true, count: 42, optional: null }
    };
    const raw = token(payload, header);

    assert.deepEqual(plain(jwt.decode(raw)), { raw, header, payload, signature: '-_8A_w' });
});

test('decode trims input and strips a case-insensitive Bearer prefix', () => {
    const raw = token();
    for (const input of [` \n${raw}\t `, `Bearer ${raw}`, ` \t bEaReR ${raw} \n`]) {
        assert.equal(jwt.decode(input).raw, raw);
    }
});

test('decode permits an empty signature for an unsecured JWT', () => {
    const raw = token({ sub: 'unsigned' }, { alg: 'none' }, '');
    assert.equal(jwt.decode(raw).signature, '');
    assert.equal(jwt.decode(raw).raw, raw);
});

test('decode rejects malformed input without disclosing token data', async t => {
    const header = encode({ alg: 'RS256' });
    const payload = encode({ sub: 'private-claim-marker' });
    const invalidUtf8 = Buffer.concat([
        Buffer.from('{"value":"'),
        Buffer.from([0xc3, 0x28]),
        Buffer.from('"}')
    ]).toString('base64url');
    const invalid = [
        ['undefined', undefined],
        ['null', null],
        ['number', 123],
        ['object', {}],
        ['array', []],
        ['empty input', ' \t '],
        ['missing segment', `${header}.${payload}`],
        ['extra segment', `${header}.${payload}.AA.AA`],
        ['five-part JWE', `${header}.AA.${payload}.AA.AA`],
        ['empty header', `.${payload}.AA`],
        ['empty payload', `${header}..AA`],
        ['header padding', `${header}=.${payload}.AA`],
        ['payload padding', `${header}.${payload}=.AA`],
        ['standard base64 plus', `${header}.${payload}.+w`],
        ['standard base64 slash', `${header}.${payload}./w`],
        ['signature padding', `${header}.${payload}.AA==`],
        ['invalid header alphabet', `!${header}.${payload}.AA`],
        ['invalid payload alphabet', `${header}.!${payload}.AA`],
        ['impossible header length', `A.${payload}.AA`],
        ['impossible payload length', `${header}.A.AA`],
        ['impossible signature length', `${header}.${payload}.A`],
        ['internal whitespace', `${header}.${payload}.A A`],
        ['invalid header UTF-8', `${invalidUtf8}.${payload}.AA`],
        ['invalid payload UTF-8', `${header}.${invalidUtf8}.AA`],
        ['invalid header JSON', `${Buffer.from('{').toString('base64url')}.${payload}.AA`],
        ['invalid payload JSON', `${header}.${Buffer.from('{').toString('base64url')}.AA`]
    ];

    for (const [name, input] of invalid) {
        await t.test(name, () => assertSafeError(input));
    }
});

test('decode requires JSON objects in both header and payload', async t => {
    for (const [name, value] of [['null', null], ['array', []], ['string', 'claim'], ['number', 7], ['boolean', true]]) {
        await t.test(`${name} header`, () => assertSafeError(`${encode(value)}.${encode({ sub: 'private-claim-marker' })}.AA`));
        await t.test(`${name} payload`, () => assertSafeError(`${encode({ alg: 'none' })}.${encode(value)}.`));
    }
});

test('findTokens traverses nested JSON values in order and normalizes duplicates', () => {
    const first = token({ sub: 'first' });
    const second = token({ sub: 'second' });
    const third = token({ sub: 'third' }, { alg: 'none' }, '');
    const input = {
        access_token: `Bearer ${first}`,
        nested: [null, 1, false, { token: second }, [first, ` bEaReR ${second} `]],
        last: third
    };

    assert.deepEqual(Array.from(jwt.findTokens(input)), [first, second, third]);
});

test('findTokens discovers JSON-encoded MCP content text recursively', () => {
    const first = token({ sub: 'content' });
    const second = token({ sub: 'nested-content' });
    const input = {
        content: [
            { type: 'text', text: JSON.stringify({ access_token: first, nested: [second, first] }) },
            { type: 'text', text: JSON.stringify(JSON.stringify({ token: second })) }
        ]
    };

    assert.deepEqual(Array.from(jwt.findTokens(input)), [first, second]);
});

test('findTokens extracts embedded candidates in text order and ignores malformed tokens', () => {
    const first = token({ sub: 'embedded-first' });
    const second = token({ sub: 'embedded-second' });
    const invalid = `${encode({ alg: 'RS256' })}.not-json.AA`;
    const text = `Response (${first}); malformed (${invalid}); Authorization: Bearer ${second}\nRepeated "${first}"`;

    assert.deepEqual(Array.from(jwt.findTokens(text)), [first, second]);
});

test('findTokens ignores invalid values, ordinary text, and five-part JWE', () => {
    const header = encode({ alg: 'RS256' });
    const payload = encode({ sub: 'not-a-compact-JWT' });
    for (const input of [undefined, null, false, 0, {}, [], '', 'ordinary response', `${header}.AA.${payload}.AA.AA`]) {
        assert.deepEqual(Array.from(jwt.findTokens(input)), []);
    }
});

test('findTokens does not mistake a malformed signature for a shorter valid token', () => {
    const raw = token();
    assert.deepEqual(Array.from(jwt.findTokens([`${raw}=`, `${raw}+`, `${raw}/`])), []);
    assert.deepEqual(Array.from(jwt.findTokens(`access_token=${raw}`)), [raw]);
});
