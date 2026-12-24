import { describe, expect, it } from "vitest";
import { hostGate, hostNameOf, isPrivateAddress, lanUrls, machineNames, networkOf } from "./network.js";

const names = machineNames("Workshop.example.net");

describe("hostNameOf", () => {
  it("reads names, addresses and ports", () => {
    expect(hostNameOf("Bench.LAN:8792")).toBe("bench.lan");
    expect(hostNameOf("[::1]:8792")).toBe("[::1]");
    expect(hostNameOf("localhost.")).toBe("localhost");
    expect(hostNameOf("localhost.:80")).toBe("localhost");
  });

  it.each([undefined, "", "a b", "evil@localhost", "localhost/x", "localhost:80:80", "[::1", "<script>"])("refuses %s", (header) => {
    expect(hostNameOf(header)).toBeUndefined();
  });
});

describe("hostGate", () => {
  it("on this computer only, answers to nothing but itself", () => {
    const isOurs = hostGate({ host: "127.0.0.1", publicBaseUrl: null, allowedHosts: [] }, names);
    for (const ours of ["localhost:8792", "127.0.0.1:8792", "[::1]:8792"]) expect(isOurs(ours), ours).toBe(true);
    for (const other of ["attacker.example:8792", "192.168.1.20:8792", "workshop.local:8792", "localhost.attacker.example", "127.0.0.1.nip.example", undefined]) expect(isOurs(other), other).toBe(false);
  });

  it("on the network, also answers to private addresses and its own names", () => {
    const isOurs = hostGate({ host: "0.0.0.0", publicBaseUrl: null, allowedHosts: [] }, names);
    for (const ours of ["192.168.1.20:8792", "10.1.2.3", "172.31.0.1:1", "100.100.1.1:8792", "[fd12::1]:8792", "workshop.local:8792", "WORKSHOP:8792", "workshop.example.net"]) expect(isOurs(ours), ours).toBe(true);
    for (const other of ["0.0.0.0:8792", "[::]:8792", "attacker.example", "203.0.113.9:8792", "172.32.0.1", "other.local", "192.168.1.20.attacker.example", "[2001:db8::1]"]) expect(isOurs(other), other).toBe(false);
  });

  it("follows the server when that starts or stops to listen beyond this computer", () => {
    const rules = { host: "127.0.0.1", publicBaseUrl: null, allowedHosts: [] };
    const isOurs = hostGate(rules, names);
    const answers = ["192.168.1.20:8792", "workshop.local", "localhost", "attacker.example"];
    expect(answers.map(isOurs)).toEqual([false, false, true, false]);
    rules.host = "0.0.0.0";
    expect(answers.map(isOurs)).toEqual([true, true, true, false]);
    rules.host = "127.0.0.1";
    expect(answers.map(isOurs)).toEqual([false, false, true, false]);
  });

  it("answers to the public address and to extra names", () => {
    const isOurs = hostGate({ host: "127.0.0.1", publicBaseUrl: "https://bench.example", allowedHosts: ["proxy.internal"] }, names);
    expect(isOurs("bench.example")).toBe(true);
    expect(isOurs("proxy.internal:8080")).toBe(true);
    expect(isOurs("www.bench.example")).toBe(false);
  });

  it("answers to the exact address it was told to listen on", () => {
    expect(hostGate({ host: "203.0.113.9", publicBaseUrl: null, allowedHosts: [] }, names)("203.0.113.9:8792")).toBe(true);
    expect(hostGate({ host: "2001:db8::5", publicBaseUrl: null, allowedHosts: [] }, names)("[2001:db8::5]:8792")).toBe(true);
  });
});

describe("networkOf", () => {
  it("counts one person's IPv6 addresses as one", () => {
    for (const address of ["2001:db8:1:2::1", "2001:DB8:1:2:ffff:1:2:3", "2001:0db8:0001:0002::", "2001:db8:1:2::9%en0"]) expect(networkOf(address), address).toBe("2001:db8:1:2::/64");
    expect(networkOf("2001:db8:1:3::1")).not.toBe(networkOf("2001:db8:1:2::1"));
    expect(networkOf("2001:db8:1:3::1", 48)).toBe("2001:db8:1::/48");
    expect(networkOf("2001:db8::1:2:3:4:5")).toBe("2001:db8:0:1::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
  });

  it("leaves IPv4 addresses as they are, also when written as IPv6", () => {
    for (const address of ["192.168.1.20", "::ffff:192.168.1.20", "::FFFF:192.168.1.20"]) for (const bits of [64, 48] as const) expect(networkOf(address, bits), address).toBe("192.168.1.20");
    expect(networkOf("unknown")).toBe("unknown");
    expect(networkOf(`${"%".repeat(100_000)}\n`)).toBe("");
  });
});

describe("addresses", () => {
  it("tells private addresses from public ones", () => {
    for (const address of ["10.0.0.1", "172.16.0.1", "192.168.0.1", "169.254.1.1", "::1", "fe80::1", "[fd00::1]"]) expect(isPrivateAddress(address), address).toBe(true);
    for (const address of ["11.0.0.1", "172.15.0.1", "192.169.0.1", "8.8.8.8", "2001:db8::1", "localhost", ""]) expect(isPrivateAddress(address), address).toBe(false);
  });

  it("lists what other devices can open, likeliest first", () => {
    const entry = (address: string, internal = false) => ({ address, internal, family: "IPv4" as const, netmask: "255.255.255.0", mac: "00:00:00:00:00:00", cidr: `${address}/24` });
    const interfaces = { lo: [entry("127.0.0.1", true)], docker0: [entry("172.17.0.1")], vpn: [entry("100.100.1.1")], wifi: [entry("169.254.3.4"), entry("192.168.1.20")], modem: [entry("203.0.113.9")] };
    expect(lanUrls({ host: "0.0.0.0", port: 8792 }, interfaces, false)).toEqual(["http://192.168.1.20:8792", "http://100.100.1.1:8792"]);
    expect(lanUrls({ host: "127.0.0.1", port: 8792 }, interfaces, false)).toEqual([]);
    expect(lanUrls({ host: "192.168.1.20", port: 80 }, interfaces, false)).toEqual(["http://192.168.1.20:80"]);
    expect(lanUrls({ host: "0.0.0.0", port: 8792 }, interfaces, true)).toEqual([]);
  });

  it("works without a computer name", () => {
    expect(machineNames("")).toEqual([]);
    expect(machineNames("Bench.local")).toEqual(["bench.local", "bench"]);
  });
});
