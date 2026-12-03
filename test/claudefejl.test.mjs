import { describe, it, expect } from 'vitest';
import { claudeFejl } from '../electron/lib/claudeFejl.mjs';

describe('Claudes fejl i bundlinjen', () => {
  it('oversaetter de kendte fejl og lader andre vaere', () => {
    const fejl401 = new Error('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_1"}');
    expect(claudeFejl(fejl401)).toMatch(/rejected your API key/);
    expect(claudeFejl(Object.assign(new Error('x'), { status: 403 }))).toMatch(/does not have access/);
    expect(claudeFejl(Object.assign(new Error('x'), { status: 429 }))).toMatch(/busy/);
    expect(claudeFejl(new Error('529 {"type":"error","error":{"type":"overloaded_error"}}'))).toMatch(/busy/);
    expect(claudeFejl(new Error('400 {"error":{"message":"Your credit balance is too low to access the Anthropic API."}}'))).toMatch(/credit is used up/);
    expect(claudeFejl(Object.assign(new Error('Connection error.'), { name: 'APIConnectionError' }))).toMatch(/No connection/);
    expect(claudeFejl(new Error('The file is not available right now'))).toBeNull();
    expect(claudeFejl(new Error('A work folder named Dune already exists'))).toBeNull();
  });
});
