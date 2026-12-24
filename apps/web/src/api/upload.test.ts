import { afterEach, expect, it, vi } from "vitest";
import { upload } from "./upload.js";

afterEach(() => vi.unstubAllGlobals());

const answering = (status: number, responseText: string): void => {
  vi.stubGlobal("XMLHttpRequest", class {
    upload = {};
    status = status;
    responseText = responseText;
    onload?: () => void;
    open(): void {}
    setRequestHeader(): void {}
    send(): void {
      this.onload!();
    }
  });
};
const send = () => upload(new File(["solid"], "lid.stl"), {});

it("ends with a clear word when something in between answers with a page", async () => {
  answering(413, "<html><h1>413 Request Entity Too Large</h1></html>");
  await expect(send()).rejects.toThrow("lid.stl is too big to send this way.");
  answering(502, "<html>Bad gateway</html>");
  await expect(send()).rejects.toThrow("lid.stl was not saved. Try again.");
  answering(400, JSON.stringify({ ok: false, error: { code: "invalid", message: "This is not a model." } }));
  await expect(send()).rejects.toThrow("This is not a model.");
});
