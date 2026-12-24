/** Getting BenchLedger onto a phone, where most of the bench work happens. */
import { useSyncExternalStore } from "react";
import qrcode from "qrcode-generator";
import { Mat, Panel } from "../../kit/index.js";
import { addressesOf } from "./address.js";
import type { ServerStatus } from "../../api/status.js";
import { LetIn, LetInSwitch } from "./let-in.js";
import css from "./phone.module.css";

const PHONE = "(pointer: coarse) and (width < 52rem)";

/** True on a phone, where showing a code to scan or a command to paste makes no sense. */
export function useOnPhone(): boolean {
  return useSyncExternalStore((changed) => {
    const query = window.matchMedia(PHONE);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, () => window.matchMedia(PHONE).matches);
}

/** Where a link to "/connect#other-devices" leads. */
export const OTHER_DEVICES = "other-devices";

export function PhonePanel({ status }: { status: ServerStatus }) {
  const onPhone = useOnPhone();
  if (onPhone) {
    // Opened from the Home Screen already, so there is nothing left to explain.
    if (window.matchMedia("(display-mode: standalone)").matches) return null;
    return <Panel title="Keep it on your Home Screen"><HomeScreen /></Panel>;
  }
  return (
    <Panel title="Phone and other computers" id={OTHER_DEVICES}>
      <div className={css.phone}>
        {addressesOf(status).elsewhere.length === 0 ? <LetIn status={status} /> : (
          <>
            {status.network && <LetInSwitch status={status} network={status.network} />}
            <OpenThere status={status} />
            <HomeScreen />
          </>
        )}
      </div>
    </Panel>
  );
}

/** The address of the workshop for another device, to scan or to type. */
export function OpenThere({ status }: { status: ServerStatus }) {
  const { elsewhere: [address], web } = addressesOf(status);
  if (!address) return null;
  return (
    <>
      <Mat scale={18} className={css.mat}><QrCode text={address} /></Mat>
      <p>{address === web ? "Point" : "On the same Wi-Fi, point"} your phone's camera at the code, or open <b>{address.replace(/^https?:\/\//u, "")}</b></p>
      {status.network?.here && (
        <details className={css.trouble}>
          <summary>It does not open there?</summary>
          <ul>
            <li>If this computer asks whether Node may accept connections, allow it.</li>
            <li>A Wi-Fi for guests keeps devices apart. Use the same Wi-Fi as this computer.</li>
          </ul>
        </details>
      )}
    </>
  );
}

function HomeScreen() {
  return (
    <dl className={css.home}>
      <div><dt>iPhone</dt><dd>Share, then Add to Home Screen</dd></div>
      <div><dt>Android</dt><dd>Menu, then Add to Home screen</dd></div>
    </dl>
  );
}

/** Dark squares on a white label in both themes, because some cameras cannot read it the other way round. */
export function QrCode({ text }: { text: string }) {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
  }
  return <svg className={css.code} viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={`Code that opens ${text}`} shapeRendering="crispEdges"><path d={path} /></svg>;
}
