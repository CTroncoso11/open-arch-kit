import { describe, expect, it } from 'vitest';
import { isLinkLocal, isPrivate, networkOf } from './private-address.js';

describe('what is not a place on the internet', () => {
  it.each([
    ['0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.0.0.8', '192.168.1.1', '198.18.0.1', '224.0.0.1', '240.0.0.1', '255.255.255.255'],
    ['192.88.99.1', '192.0.2.1', '198.51.100.7', '203.0.113.9'],
    ['::', '::1', '::7f00:1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%eth0', 'ff02::1', '64:ff9b::a9fe:a9fe', '2001::1', '2002:7f00:1::'],
    ['64:ff9b:1::1', '64:ff9b:1:ffff::1', 'fec0::1', 'feff::1', '100::1', '100:0:0:1::1', '2001:2::1', '2001:10::1', '2001:db8::1', '3fff:fff::1', '5f00::1'],
    ['::ffff:10.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:c0a8:0101', '::ffff:203.0.113.9'],
  ])('covers %s and the others of its kind', (...addresses) => {
    expect(addresses.filter((address) => !isPrivate(address))).toEqual([]);
  });

  it('leaves the addresses of the internet alone, also those beside a special range', () => {
    const open = ['1.1.1.1', '93.184.216.34', '100.63.255.255', '172.32.0.1', '192.0.1.1', '192.0.3.1', '192.88.98.1', '198.51.101.1', '203.0.112.1', '223.255.255.255', '::ffff:1.1.1.1', '::ffff:101:101'];
    const open6 = ['2001:200::1', '2001:4860:4860::8888', '2001:db7::1', '2001:db9::1', '2003::1', '2400:cb00::1', '2606:4700:4700::1111', '2a00:1450::1', '3ffe::1', '3fff:1000::1'];
    expect([...open, ...open6].filter(isPrivate)).toEqual([]);
  });

  it('knows where a cloud keeps the data of a machine, however it is written', () => {
    expect(['169.254.169.254', '::ffff:169.254.169.254', '::ffff:a9fe:a9fe', 'fe80::1', '64:ff9b::a9fe:a9fe'].filter((address) => !isLinkLocal(address))).toEqual([]);
    expect(['10.0.0.1', '1.1.1.1', '::1', '2606:4700::1', 'apps.example'].filter(isLinkLocal)).toEqual([]);
  });
});

describe('the network that a limit counts', () => {
  it.each([
    ['203.0.113.9', '203.0.113.9'],
    ['::ffff:203.0.113.9', '203.0.113.9'],
    ['::ffff:cb00:7109', '203.0.113.9'],
    ['2606:4700:1:2::1', '2606:4700:1:2::/64'],
    ['2606:4700:0001:0002:ffff:ffff:ffff:ffff', '2606:4700:1:2::/64'],
    ['2606:4700::1:2:3', '2606:4700:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['u-1', 'u-1'],
  ])('of %s is %s', (address, network) => {
    expect(networkOf(address)).toBe(network);
  });
});
