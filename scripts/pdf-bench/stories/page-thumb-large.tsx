// A page's thumbnail in every state, at the two larger sizes the Board
// shows. page-thumb has the states and the two smaller sizes.

import { ThumbStates } from './page-thumb';

export default function PageThumbLarge() {
  return <ThumbStates heights={[200, 280]} />;
}
