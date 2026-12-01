import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, zipSync } from "fflate";
import { conferirZip, descompactarZip, ErroZipGrande } from "./zip-seguro";

describe("zip seguro (A3)", () => {
  it("descompacta pacote normal, respeitando o filtro", () => {
    const zip = zipSync({ "a.xml": strToU8("<a/>"), "b.bin": strToU8("x") });
    const r = descompactarZip(zip, { filter: (f) => f.name.endsWith(".xml") });
    expect(Object.keys(r)).toEqual(["a.xml"]);
    expect(strFromU8(r["a.xml"])).toBe("<a/>");
  });

  it("recusa pacote acima do limite descompactado", () => {
    const zip = zipSync({ "a.xml": new Uint8Array(2 * 1024 * 1024) }, { level: 9 });
    expect(() => descompactarZip(zip, { limite: 1024 * 1024 })).toThrow(ErroZipGrande);
    expect(() => conferirZip(zip, { limite: 1024 * 1024 })).toThrow(ErroZipGrande);
  });

  it("recusa proporção de compressão suspeita (zip bomb)", () => {
    // 20 MB de zeros comprimem para ~20 KB: proporção de ~1000:1.
    const zip = zipSync({ "word/document.xml": new Uint8Array(20 * 1024 * 1024) }, { level: 9 });
    expect(() => descompactarZip(zip)).toThrow(ErroZipGrande);
  });

  it("entradas fora do filtro não contam para o limite", () => {
    const zip = zipSync({ "grande.bin": new Uint8Array(2 * 1024 * 1024), "a.xml": strToU8("<a/>") });
    const r = descompactarZip(zip, { limite: 1024 * 1024, filter: (f) => f.name === "a.xml" });
    expect(Object.keys(r)).toEqual(["a.xml"]);
  });

  it("entrada sem compressão também conta para o limite", () => {
    const zip = zipSync({ "a.xml": strToU8("x".repeat(1000)) }, { level: 0 });
    expect(() => descompactarZip(zip, { limite: 500 })).toThrow(ErroZipGrande);
  });

  it("recusa pacote com entradas demais", () => {
    const muitos = Object.fromEntries(
      Array.from({ length: 10_001 }, (_, i) => [`f${i}.txt`, new Uint8Array(0)]),
    );
    expect(() => conferirZip(zipSync(muitos))).toThrow(ErroZipGrande);
  });
});
