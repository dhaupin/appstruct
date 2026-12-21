import { describe, it, expect } from 'vitest';
import { isDomainAllowed, isOnline, isPrivateAddress, networkFetch } from '../src/index';

describe('network utilities', () => {
  it('isDomainAllowed exists', () => {
    expect(typeof isDomainAllowed).toBe('function');
  });
  it('isOnline exists', () => {
    expect(typeof isOnline).toBe('function');
  });
});

describe('isPrivateAddress', () => {
  it('refuses the metadata service and every loopback spelling', () => {
    for (const url of [
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1:8080/',
      'http://127.1.2.3/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[::]/',
      'http://localhost/',
      'http://api.localhost/',
    ]) {
      expect(isPrivateAddress(url), url).toBe(true);
    }
  });

  it('sees through an IPv4 address mapped into IPv6', () => {
    expect(isPrivateAddress('http://[::ffff:127.0.0.1]/')).toBe(true);
    expect(isPrivateAddress('http://[::ffff:7f00:1]/')).toBe(true);
    expect(isPrivateAddress('http://[::ffff:169.254.169.254]/')).toBe(true);
    expect(isPrivateAddress('http://[::ffff:a9fe:a9fe]/')).toBe(true);
  });

  it('sees through the root-qualified spelling of a name', () => {
    // `localhost.` is the same host as `localhost`: the trailing dot only says
    // "absolute name", and a resolver answers it with the loopback address.
    expect(isPrivateAddress('http://localhost./')).toBe(true);
    expect(isPrivateAddress('http://LOCALHOST./')).toBe(true);
    expect(isPrivateAddress('http://api.localhost./')).toBe(true);
    expect(isPrivateAddress('http://127.0.0.1./')).toBe(true);
  });

  it('refuses the private ranges and the carrier-grade NAT block', () => {
    for (const url of ['http://10.1.2.3/', 'http://172.16.0.1/', 'http://172.31.255.254/', 'http://192.168.1.1/', 'http://100.64.0.1/']) {
      expect(isPrivateAddress(url), url).toBe(true);
    }
    expect(isPrivateAddress('http://172.32.0.1/')).toBe(false);
    expect(isPrivateAddress('http://100.128.0.1/')).toBe(false);
  });

  it('refuses link-local and unique-local IPv6', () => {
    expect(isPrivateAddress('http://[fe80::1]/')).toBe(true);
    expect(isPrivateAddress('http://[fd12:3456::1]/')).toBe(true);
  });

  it('allows public names and public addresses', () => {
    expect(isPrivateAddress('https://api.example.com/v1')).toBe(false);
    expect(isPrivateAddress('https://[2606:4700::1111]/')).toBe(false);
    expect(isPrivateAddress('https://8.8.8.8/')).toBe(false);
  });

  it('refuses what it cannot parse', () => {
    expect(isPrivateAddress('not a url')).toBe(true);
    expect(isPrivateAddress('')).toBe(true);
  });
});

describe('networkFetch', () => {
  it('refuses a private address before it dials, even when the check is skipped', async () => {
    await expect(networkFetch('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/private address/);
    await expect(networkFetch('http://[::ffff:127.0.0.1]/', { skipDomainCheck: true })).rejects.toThrow(/private address/);
  });

  it('lets a caller opt in, and then it really does dial', async () => {
    await expect(
      networkFetch('http://127.0.0.1:1/', { allowPrivateHosts: true, retries: 0, timeout: 500 }),
    ).rejects.not.toThrow(/private address/);
  });
});
