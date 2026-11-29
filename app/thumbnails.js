/* DING: Desktop Icons New Generation for GNOME Shell
 *
 * Copyright (C) 2021 Sergio Costas (rastersoft@gmail.com)
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
// SPDX-License-Identifier: GPL-3.0-only
'use strict';
import GnomeDesktop from 'gi://GnomeDesktop?version=4.0';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gettext from 'gettext';

const _ = Gettext.domain('deskspace').gettext;

export var ThumbnailLoader = class {
    constructor(desktopManager, codePath) {
        this._timeoutValue = 5000;
        this._codePath = codePath;
        this._thumbList = [];
        this._requests = new Map();
        this._activeRequest = null;
        if (!GnomeDesktop) {
            desktopManager.dbusManager.doNotify(_('GnomeDesktop-4.0 GIR file not found'),
                _('GnomeDesktop-4.0.gir file is missing. Please, install the required package in your system.'));
        } else {
            this._thumbnailFactoryNormal = GnomeDesktop.DesktopThumbnailFactory.new(GnomeDesktop.DesktopThumbnailSize.NORMAL);
            this._thumbnailFactoryLarge = GnomeDesktop.DesktopThumbnailFactory.new(GnomeDesktop.DesktopThumbnailSize.LARGE);
            if (this._thumbnailFactoryLarge.generate_thumbnail_async) {
                this._useAsyncAPI = true;
            } else {
                this._useAsyncAPI = false;
                print('Failed to detected async api for thumbnails');
            }
        }
    }

    _generateThumbnail(file, resolve, owner) {
        // Snapshot the input: queued work must not keep a desktop icon alive.
        const request = {
            data: {
                file: file.file, uri: file.uri, path: file.path,
                modifiedTime: file.modifiedTime, displayName: file.displayName,
            },
            owner, resolve, work: new Gio.Cancellable(), timeout: 0, process: null,
        };
        this._requests.set(owner, request);
        this._thumbList.push(request);
        if (!this._activeRequest)
            this._launchNewBuild();
    }

    cancel(cancellable) {
        cancellable.cancel();
        const request = this._requests.get(cancellable);
        if (request)
            this._finishRequest(request, null);
    }

    _finishRequest(request, thumbnail) {
        if (!this._requests.delete(request.owner))
            return;
        const active = this._activeRequest === request;
        if (active)
            this._activeRequest = null;
        this._thumbList = this._thumbList.filter(item => item !== request);
        this._removeTimeout(request);
        request.work.cancel();
        if (request.process) {
            request.process.force_exit();
            request.process = null;
        }
        request.resolve(thumbnail);
        request.resolve = null;
        if (active)
            this._launchNewBuild();
    }

    _launchNewBuild() {
        const request = this._thumbList.shift();
        if (!request)
            return;
        this._activeRequest = request;
        if (request.owner.is_cancelled()) {
            this._finishRequest(request, null);
            return;
        }
        try {
            const file = request.data;
            if (!file.file.query_exists(null) ||
                this._thumbnailFactoryLarge.has_valid_failed_thumbnail(file.uri, file.modifiedTime)) {
                this._finishRequest(request, null);
            } else if (this._useAsyncAPI) {
                this._createThumbnailAsync(request);
            } else {
                this._createThumbnailSubprocess(request);
            }
        } catch (error) {
            print(`Error starting thumbnail: ${error.message}`);
            this._finishRequest(request, null);
        }
    }

    _startTimeout(request, expired) {
        request.timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._timeoutValue, () => {
            request.timeout = 0;
            print(`Timeout while generating thumbnail for ${request.data.displayName}`);
            expired();
            return GLib.SOURCE_REMOVE;
        });
    }

    _createThumbnailAsync(request) {
        const file = request.data;
        const fileInfo = file.file.query_info('standard::content-type,time::modified', Gio.FileQueryInfoFlags.NONE, null);
        const modifiedTime = fileInfo.get_attribute_uint64('time::modified');
        this._startTimeout(request, () => request.work.cancel());
        this._thumbnailFactoryLarge.generate_thumbnail_async(file.uri, fileInfo.get_content_type(), request.work, (obj, res) => {
            try {
                const thumbnailPixbuf = obj.generate_thumbnail_finish(res);
                if (this._activeRequest !== request)
                    return;
                this._thumbnailFactoryLarge.save_thumbnail_async(thumbnailPixbuf, file.uri, modifiedTime, request.work, (obj2, res2) => {
                    try {
                        obj2.save_thumbnail_finish(res2);
                        if (this._activeRequest === request)
                            this._completeThumbnail(request);
                    } catch (error) {
                        if (this._activeRequest === request)
                            this._createFailedThumbnailAsync(request, modifiedTime);
                    }
                });
            } catch (error) {
                if (this._activeRequest === request)
                    this._createFailedThumbnailAsync(request, modifiedTime);
            }
        });
    }

    _createFailedThumbnailAsync(request, modifiedTime) {
        this._removeTimeout(request);
        request.work = new Gio.Cancellable();
        this._startTimeout(request, () => this._finishRequest(request, null));
        this._thumbnailFactoryLarge.create_failed_thumbnail_async(request.data.uri, modifiedTime, request.work, (obj, res) => {
            try {
                obj.create_failed_thumbnail_finish(res);
            } catch (error) {
                if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    print(`Error while creating failed thumbnail: ${error.message}`);
            }
            if (this._activeRequest === request)
                this._finishRequest(request, null);
        });
    }

    _createThumbnailSubprocess(request) {
        const file = request.data;
        const args = [GLib.build_filenamev([this._codePath, 'createThumbnail.js']), file.path];
        request.process = new Gio.Subprocess({argv: args});
        request.process.init(null);
        this._startTimeout(request, () => request.process.force_exit());
        request.process.wait_check_async(request.work, (source, result) => {
            try {
                const success = source.wait_check_finish(result);
                if (this._activeRequest !== request)
                    return;
                request.process = null;
                if (success)
                    this._completeThumbnail(request);
                else
                    this._finishRequest(request, null);
            } catch (error) {
                if (this._activeRequest !== request)
                    return;
                request.process = null;
                try {
                    if (!request.owner.is_cancelled())
                        this._thumbnailFactoryLarge.create_failed_thumbnail(file.uri, file.modifiedTime);
                } catch (markerError) {
                    print(`Error while creating failed thumbnail: ${markerError.message}`);
                } finally {
                    this._finishRequest(request, null);
                }
            }
        });
    }

    _removeTimeout(request) {
        if (request.timeout) {
            GLib.source_remove(request.timeout);
            request.timeout = 0;
        }
    }

    _completeThumbnail(request) {
        if (!this._resolveThumbnail(request.data, thumbnail => this._finishRequest(request, thumbnail)))
            this._finishRequest(request, null);
    }

    _resolveThumbnail(file, resolve) {
        let thumbnail = this._thumbnailFactoryLarge.lookup(file.uri, file.modifiedTime);
        if (thumbnail === null)
            thumbnail = this._thumbnailFactoryNormal.lookup(file.uri, file.modifiedTime);
        if (thumbnail === null)
            return false;
        resolve(thumbnail);
        return true;
    }

    getThumbnail(file, cancellable = new Gio.Cancellable()) {
        return new Promise(resolve => {
            if (cancellable.is_cancelled()) {
                resolve(null);
                return;
            }
            try {
                if (!this._resolveThumbnail(file, resolve)) {
                    if (!this._thumbnailFactoryLarge.has_valid_failed_thumbnail(file.uri, file.modifiedTime) &&
                        this._thumbnailFactoryLarge.can_thumbnail(file.uri, file.attributeContentType, file.modifiedTime))
                        this._generateThumbnail(file, resolve, cancellable);
                    else
                        resolve(null);
                }
            } catch (error) {
                print(`Error when asking for a thumbnail for ${file.displayName}: ${error.message}\n${error.stack}`);
                resolve(null);
            }
        });
    }
};
