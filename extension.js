// SPDX-License-Identifier: GPL-3.0-only
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {WorkspaceBehaviors} from './workspaceBehaviors.js';

/** Own the three optional behaviors for this enable cycle. */
export default class Flowspace extends Extension {
    enable() {
        this._behaviors = new WorkspaceBehaviors(this.getSettings());
        this._behaviors.enable();
    }

    disable() {
        this._behaviors.disable();
        this._behaviors = null;
    }
}
