// Fingerprint unlock (ARC-0009). The names below are on people's devices already: do not change them.
import {passkeyStore,passkeySupported} from './shared-passkey.js';
export {passkeySupported};
export const {hasPasskey,removePasskey,createPasskey,openPasskey,savePasskey}=passkeyStore({record:'marketView.passkey',name:'Market View',info:'market-view passkey v1'});
