/** Zooming and sliding a flat picture inside a frame. All sizes are in pixels; the picture is centred at rest. */
export interface Zoom {
  /** 1 fits the whole picture in the frame. */
  scale: number;
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}

export const FITTED: Zoom = { scale: 1, x: 0, y: 0 };
const MOST = 12;

/** The size of a picture once it fits. Small pictures are not blown up past twice their size. */
export function fitted(picture: Size, frame: Size): Size {
  const scale = Math.min(frame.width / picture.width, frame.height / picture.height, 2);
  return { width: picture.width * scale, height: picture.height * scale };
}

/** Keeps the picture from being pushed out of its frame. */
export function held({ scale, x, y }: Zoom, picture: Size, frame: Size): Zoom {
  const spare = (length: number, room: number): number => Math.max(0, (length * scale - room) / 2);
  const [across, down] = [spare(picture.width, frame.width), spare(picture.height, frame.height)];
  // Adding zero turns -0 into 0.
  return { scale, x: Math.min(across, Math.max(-across, x)) + 0, y: Math.min(down, Math.max(-down, y)) + 0 };
}

/** Zooms so that the spot under the finger stays under the finger. `at` counts from the middle of the frame. */
export function zoomed(zoom: Zoom, by: number, at: { x: number; y: number }, picture: Size, frame: Size): Zoom {
  const scale = Math.min(MOST, Math.max(1, zoom.scale * by));
  const change = scale / zoom.scale;
  return held({ scale, x: at.x - (at.x - zoom.x) * change, y: at.y - (at.y - zoom.y) * change }, picture, frame);
}
