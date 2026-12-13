import type { ReactNode } from 'react';

import type { BackdropView as Layout } from '../../shared/markup/backdropView';

/**
 * A picture on its backdrop, as the core saves it (see backdropView): the
 * fill under all of it, and the picture in its place with its corners
 * rounded and its shadow. The sizes are worked out from the core's own
 * layout, so they can only be given as numbers here. Mark Up Image's
 * picture and Add Backdrop's preview are both drawn with it.
 */
export function BackdropFrame({
  view,
  children,
}: {
  view: Layout;
  /** The picture, filling the place it is given. */
  children: ReactNode;
}) {
  return (
    <div
      className="relative shrink-0"
      style={{ width: view.width, height: view.height }}
    >
      <img
        src={view.fill}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-fill select-none"
      />
      {/* Round corners, not the app's squircles: the core rounds the
          picture's with circles. */}
      <div
        className="absolute overflow-hidden [corner-shape:round]"
        style={{
          left: view.left,
          top: view.top,
          width: view.pictureWidth,
          height: view.pictureHeight,
          borderRadius: view.radius,
          boxShadow: view.shadow,
        }}
      >
        {children}
      </div>
    </div>
  );
}
