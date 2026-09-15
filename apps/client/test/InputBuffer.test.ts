import { describe, expect, it, vi } from 'vitest';
import { InputBuffer } from '../src/game/InputBuffer.js';
describe('reconnected input', () => {
  it('continues above the acknowledged server sequence and rejects reversal', () => {
    vi.spyOn(performance,'now').mockReturnValue(1000);
    const send = vi.fn(); const input = new InputBuffer(send);
    input.setAuthoritative('RIGHT',57);
    expect(input.push('LEFT')).toBe(false);
    expect(input.push('DOWN')).toBe(true);
    expect(send).toHaveBeenCalledWith(58,'DOWN');
    input.setAuthoritative('DOWN',58);
    vi.spyOn(performance,'now').mockReturnValue(1100);
    expect(input.push('LEFT')).toBe(true);
    expect(send).toHaveBeenLastCalledWith(59,'LEFT');
    vi.restoreAllMocks();
  });
});
