// ---------------------------------------- LIBRARIES -------------------------------------------------

//  app = main window, BrowserWindow = make windows, ipcMain = manage signals, dialog = open os's windows, shell = shell of the computer
const { app, BrowserWindow, ipcMain, dialog, shell, screen, Menu, powerSaveBlocker } = require('electron'); //library to use electron
const path = require('path');   //library to use paths
const fs = require('fs');   //library to use file system
const mammoth = require('mammoth'); //library to read word files
const os = require('os'); //library to manage the operative system

let layout = null;  //size of windows
let isQuitting = false;
let powerSaveId = null;

let launcherWindow; // window to choose the campaign
let mainWindow;     // main window with all features
let notesWindow;    // window with DM's notes
let manualsWindow;  // window with manuals directory
let playerWindow;   // window with the players' screen
let playerControllerWindow; //window for the control of the players' screen
let initiativeWindow;   //window to managing initiative
let fileExplorerWindow;  //window to file explorer

let activeCampaignId = null;

let currentFilePath = null; // file word's path
let currentDirectoryPath = null;    //manuals directory's path
let fileWatcher = null;     // watcher to save the word file
let reloadTimeout = null;
let currentFilesFolderPath = null;  //file explorer's folder path

let savedSeason = null; //saved season to remember it
let savedSession = null;    //saved session to remember it

let pendingPdfToLoad = null;    // PDF to load

let currentlyDraggingFile = null;

let currentBgImage = null;  //background image for second screen
let currentFgImages = [];  //added element in second screen
let isBlackoutActive = false;  //if there's the blackout window
let currentViewTransform = { normX: 0, normY: 0, scale: 1}; //position and zoom for second screen

let currentInitiativeData = {list: [], round: 1, activeIndex: 0, isVisible: false }; //to keep initiative

let currentMusicFolderPath = null;  //music folder's path
let currentBackgroundsFolderPath = null; //backgrounds folder's path
const AUDIO_EXTS = ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac'];   //music extensions
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];  //image extensions

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function getRendererPath(fileName) {
    return path.join(__dirname, '..', 'renderer', fileName);
}

function getAssetsRoot() {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'assets')
        : path.join(PROJECT_ROOT, 'assets');
}

function getDefaultMusicDir() {
    return path.join(getAssetsRoot(), 'music');
}

function getDefaultBackgroundsDir() {
    return path.join(getAssetsRoot(), 'backgrounds');
}

function getUserDataRoot() {
    return app.getPath('userData');
}

function getCampaignsDir() {
    return path.join(getUserDataRoot(), 'campaigns');
}

function getCampaignsIndexPath() {
    return path.join(getUserDataRoot(), 'campaigns.json');
}

function getBookmarksFilePath() {
    return path.join(getUserDataRoot(), 'bookmarks.json');
}

//---------------------------------------LAUNCHER WINDOW---------------------------------------------------

function getSessionFilePath () {
    return path.join(getCampaignsDir(), activeCampaignId, 'session.json');
}

function getInitiativeFilePath () {
    return path.join(getCampaignsDir(), activeCampaignId, 'initiative.json');
}

function getFavoritesFilePath () {
    return path.join(getCampaignsDir(), activeCampaignId, 'favorites.json');
}

function ensureCampaignsSetup () {
    const userDataRoot = getUserDataRoot();
    const campaignsDir = getCampaignsDir();
    const campaignsIndexPath = getCampaignsIndexPath();
    const bookmarksPath = getBookmarksFilePath();

    if (!fs.existsSync(userDataRoot)) fs.mkdirSync(userDataRoot, { recursive: true });
    if (!fs.existsSync(campaignsDir)) fs.mkdirSync(campaignsDir, { recursive: true });

    if (!app.isPackaged) {
        if (!fs.existsSync(getDefaultMusicDir())) fs.mkdirSync(getDefaultMusicDir(), { recursive: true });
        if (!fs.existsSync(getDefaultBackgroundsDir())) fs.mkdirSync(getDefaultBackgroundsDir(), { recursive: true });
    }

    // Migrate bookmarks from app directory to userData if needed
    const legacyBookmarks = path.join(PROJECT_ROOT, 'bookmarks.json');
    if (!fs.existsSync(bookmarksPath) && fs.existsSync(legacyBookmarks)) {
        try { fs.copyFileSync(legacyBookmarks, bookmarksPath); } catch {}
    }

    // Migrate existing campaigns from app directory to userData if needed
    const localCampaignsIndex = path.join(PROJECT_ROOT, 'campaigns.json');
    const localCampaignsDir = path.join(PROJECT_ROOT, 'campaigns');
    if (!fs.existsSync(campaignsIndexPath) && fs.existsSync(localCampaignsIndex)) {
        try {
            fs.copyFileSync(localCampaignsIndex, campaignsIndexPath);
            if (fs.existsSync(localCampaignsDir)) {
                fs.cpSync(localCampaignsDir, campaignsDir, { recursive: true });
            }
        } catch {}
    }

    //ensuring the existing files in a campaign dir
    if(!fs.existsSync(campaignsIndexPath)) {
        const legacySession = path.join(PROJECT_ROOT, 'session.json');
        const legacyInit = path.join(PROJECT_ROOT, 'initiative.json');
        const legacyFavs = path.join(PROJECT_ROOT, 'favorites.json');

        if (fs.existsSync(legacySession) || fs.existsSync(legacyInit) || fs.existsSync(legacyFavs)) {
            const defaultId = 'camp-default';
            const targetDir = path.join(campaignsDir, defaultId);
            fs.mkdirSync(targetDir, { recursive: true });

            if (fs.existsSync(legacySession)) fs.copyFileSync(legacySession, path.join(targetDir, 'session.json'));
            if (fs.existsSync(legacyInit)) fs.copyFileSync(legacyInit, path.join(targetDir, 'initiative.json'));
            if (fs.existsSync(legacyFavs)) fs.copyFileSync(legacyFavs, path.join(targetDir, 'favorites.json'));

            const initialList = [{
                id: defaultId,
                name: 'Main Campaign',
                createAt: new Date().toISOString(),
                lastPlayed: new Date().toISOString()
            }];

            fs.writeFileSync(campaignsIndexPath, JSON.stringify(initialList, null, 2), 'utf-8');
        } else {
            fs.writeFileSync(campaignsIndexPath, JSON.stringify([], null, 2), 'utf-8');
        }
    }
}

function loadCampaignsList() {
    ensureCampaignsSetup();

    try {
        return JSON.parse(fs.readFileSync(getCampaignsIndexPath(), 'utf-8'));
    } catch {
        return [];
    }
}

function saveCampaignsList(list) {
    fs.writeFileSync(getCampaignsIndexPath(), JSON.stringify(list, null, 2), 'utf-8');
}

function createLauncherWindow() {
    Menu.setApplicationMenu(null);
    ensureCampaignsSetup();

    launcherWindow = new BrowserWindow ({
        width: 720,
        height: 540,
        center: true,
        resizable: true,
        title: 'GM CTRLPanels',
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    launcherWindow.loadFile(getRendererPath('launcher.html'));

    launcherWindow.on('closed', () => {
        launcherWindow = null;
    });
}

function resetWorkspaceState() {
    if (fileWatcher) {
        fileWatcher.close();
        fileWatcher = null;
    }
    currentFilePath = null;
    currentDirectoryPath = null;
    currentFilesFolderPath = null;
    savedSeason = null;
    savedSession = null;
    currentBgImage = null;
    currentFgImages = [];
    isBlackoutActive = false;
    currentMusicFolderPath = fs.existsSync(getDefaultMusicDir()) ? getDefaultMusicDir() : null;
    currentBackgroundsFolderPath = fs.existsSync(getDefaultBackgroundsDir()) ? getDefaultBackgroundsDir() : null;
    currentInitiativeData = { list: [], round: 1, activeIndex: 0, isVisible: false };
}

function saveCurrentCampaignSession() {
    if(!activeCampaignId) return;

    const sessionData = {
        wordFilePath: currentFilePath,
        manualsFolderPath: currentDirectoryPath,
        manualsDirectoryOpen: (manualsWindow && !manualsWindow.isDestroyed()),
        notesWindowOpen: (notesWindow && !notesWindow.isDestroyed()),
        fileExplorerWindowOpen: (fileExplorerWindow && !fileExplorerWindow.isDestroyed()),
        savedSeason: savedSeason,
        savedSession: savedSession,
        bgImage: currentBgImage,
        musicFolder: currentMusicFolderPath,
        backgroundsFolder: currentBackgroundsFolderPath,
        filesFolder: currentFilesFolderPath
    };

    try {
        fs.writeFileSync(getSessionFilePath(), JSON.stringify(sessionData, null, 2), 'utf-8');

        const list = loadCampaignsList();
        const camp = list.find(c => c.id === activeCampaignId);
        if(camp) {
            camp.lastPlayed = new Date().toISOString();
            camp.savedSession = savedSession;
            camp.savedSeason = savedSeason;
            saveCampaignsList(list);
        }
    } catch(err) {
        console.error('ERROR: saved not found: ', err);
    }
}

//----------------------------------------------IPC LAUNCHER---------------------------------------

ipcMain.handle('get-campaigns', () => {
    return loadCampaignsList();
});

ipcMain.handle('create-campaign', (event, data) => {
    const { name, master } = (typeof data === 'string')
        ? { name: data, master: ''}
        : data;

    const list = loadCampaignsList();
    const id = 'camp_' + Date.now();
    const dir = path.join(getCampaignsDir(), id);
    fs.mkdirSync(dir, { recursive: true });

    list.unshift({
        id,
        name,
        master: master || '',
        createAt: new Date().toISOString(),
        lastPlayed: null
    });
    saveCampaignsList(list);
    return list;
});

ipcMain.handle('update-campaign', (event, {id, name, master }) => {
    const list = loadCampaignsList();
    const camp = list.find(c => c.id === id);
    if(camp) {
        camp.name = name;
        camp.master = master;
        saveCampaignsList(list);
    }
    return list;
});

ipcMain.handle('delete-campaign', (event, id) => {
    let list = loadCampaignsList();
    list = list.filter(c => c.id !== id);
    saveCampaignsList(list);

    const dir = path.join(getCampaignsDir(), id);
    if(fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    return list;
});

//loading chosen campaign
ipcMain.on('load-campaign', (event, id) => {
    //resetting the panel
    activeCampaignId = id;
    resetWorkspaceState();

    //loading files and the date
    const list = loadCampaignsList();
    const camp = list.find(c => c.id === id);
    if(camp) {
        camp.lastPlayed = new Date().toISOString();
        saveCampaignsList(list);
    }

    const initPath = getInitiativeFilePath();
    if (fs.existsSync(initPath)) {
        try {
            currentInitiativeData = JSON.parse(fs.readFileSync(initPath, 'utf-8'));
        } catch {}
    }

    createPanelWindow();

    if(launcherWindow && !launcherWindow.isDestroyed()) {
        launcherWindow.close();
    }
});

//switching campaign
ipcMain.on('switch-campaign', () => {
    saveCurrentCampaignSession();

    //resetting the panel
    isQuitting = true;
    [notesWindow, manualsWindow, initiativeWindow, fileExplorerWindow, playerControllerWindow, playerWindow, pdfViewerWindow, mainWindow].forEach(win => {
        if (win && !win.isDestroyed()) win.close();
    });
    isQuitting = false;
    activeCampaignId = null;

    //creating a new panel
    createLauncherWindow();
});

app.whenReady().then(() => {
    powerSaveId = powerSaveBlocker.start('prevent-display-sleep');
    createLauncherWindow();
}); //making window when the app is ready

app.on('will-quit', () => {
    if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
        powerSaveBlocker.stop(powerSaveId);
        powerSaveId = null;
    }
});

app.on('window-all-closed', () => {
    if (fileWatcher) fileWatcher.close();
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

//---------------------------------MANAGING SIZE OF WINDOWS-------------------------------------------
//counting the perfect positions for windows
function getLayoutMetrics() {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { x, y, width, height} = primaryDisplay.workArea; //not include the application bar

    //width of the 3 columns
    const leftWidth = Math.round(width * 0.28);
    const centerWindth = Math.round(width * 0.38);
    const rightWidth = width - leftWidth - centerWindth;

    //height for the columns
    const leftTopHeight = Math.round(height * 0.5);
    const leftBottomHeight = height - leftTopHeight;
    const rightTopHeight = Math.round(height * 0.65);
    const rightBottomHeight = Math.round(height * 0.35);
    const centerHeight = 130;

    return {
        //control panel
        main: {
            x: x + leftWidth,
            y: y,
            width: centerWindth,
            height: centerHeight
        },
        //notes
        notes: {
            x: x,
            y: y,
            width: leftWidth,
            height: leftTopHeight
        },
        //initiative
        initiative: {
            x: x,
            y: y + leftTopHeight,
            width: leftWidth,
            height: leftBottomHeight
        },
        //manuals
        manuals: {
            x: x + leftWidth + centerWindth,
            y: y,
            width: rightWidth,
            height: rightTopHeight
        },

        //file explorer
        explorer: {
            x: x + leftWidth + centerWindth,
            y: y + rightTopHeight,
            width: rightWidth,
            height: rightBottomHeight
        },

        //controller
        controller: {
            x: x + Math.round(width * 0.1),
            y: y + Math.round(height * 0.05),
            width: Math.round(width * 0.8),
            height: Math.round(height * 0.88)
        },
        //pdfViewer
        pdfViewer: {
            x: x + Math.round(width * 0.12),
            y: y + Math.round(height * 0.05),
            width: Math.round(width * 0.76),
            height: Math.round(height * 0.9)
        }
        

    }
}

// ---------------------------------------- PANEL WINDOW -------------------------------------------------

function createPanelWindow() {
    layout = getLayoutMetrics();
    Menu.setApplicationMenu(null);  //removing default ber of electron

    mainWindow = new BrowserWindow({    // main bar with buttons
        x: layout.main.x,
        y: layout.main.y,
        width: layout.main.width,
        height: layout.main.height,
        resizable: true,
        title: "CTRLPanel",
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    mainWindow.loadFile(getRendererPath('index.html'));  //loading the main html file bar

    mainWindow.on('close', (e) => {
        if (!isQuitting) {
            e.preventDefault();
            saveAndQuit();
        }
    });

    // realoading saved session
    if (fs.existsSync(getSessionFilePath())) {
        try {
            const rawData = fs.readFileSync(getSessionFilePath(), 'utf-8');
            const data = JSON.parse(rawData);

            if(data.savedSeason) savedSeason = data.savedSeason;
            if(data.savedSession) savedSession = data.savedSession;

            if (data.notesWindowOpen) {
                if (data.wordFilePath && fs.existsSync(data.wordFilePath)) {
                    currentFilePath = data.wordFilePath;
                    startWatchingFile(currentFilePath);
                }

                notesWindow = new BrowserWindow({
                    x: layout.notes.x,
                    y: layout.notes.y,
                    width: layout.notes.width,
                    height: layout.notes.height,
                    title: "GM's Notes",
                    webPreferences: {
                        nodeIntegration: true,
                        contextIsolation: false
                    }
                });
                notesWindow.loadFile(getRendererPath('notes.html'));
                notesWindow.on('closed', () => { notesWindow = null; });
            }

            //if there was a music folder opened
            if(data.musicFolder && fs.existsSync(data.musicFolder)) {
                currentMusicFolderPath = data.musicFolder;
            }

            //if there was a backgrounds folder opened
            if(data.backgroundsFolder && fs.existsSync(data.backgroundsFolder)) {
                currentBackgroundsFolderPath = data.backgroundsFolder;
            }

            //if there is a saved files folder open it
            if (data.fileExplorerWindowOpen) {
                currentFilesFolderPath = data.filesFolder;
                console.log("Reloading last explored directory: ", currentFilesFolderPath);

                fileExplorerWindow = new BrowserWindow({
                    x: layout.explorer.x,
                    y: layout.explorer.y,
                    height: layout.explorer.height,
                    width: layout.explorer.width,
                    resizable: true,
                    title: "File Explorer",
                    webPreferences: {
                        nodeIntegration: true,
                        contextIsolation: false
                    }
                });

                fileExplorerWindow.loadFile(getRendererPath('file-explorer.html'));
            }
            

            if (data.manualsDirectoryOpen) {
                currentDirectoryPath = data.manualsFolderPath;
                console.log("Reloading last manuals directory: ", currentDirectoryPath);

                if(data.manualsDirectoryOpen) {
                    manualsWindow = new BrowserWindow({ //making the manuals window
                        x: layout.manuals.x,
                        y: layout.manuals.y,
                        width: layout.manuals.width,
                        height: layout.manuals.height,
                        title: "Manuals",
                        webPreferences: {
                            nodeIntegration: true,
                            contextIsolation: false
                        }
                    });

                    manualsWindow.loadFile(getRendererPath('manuals.html'));
                }
            }

            if (data.bgImage && fs.existsSync(data.bgImage)) {
                currentBgImage = data.bgImage;
            }

        } catch (err) {
            console.error("ERROR: not reloaded session: ", err);
        }
    }
}

// ---------------------------------------- MANAGE NOTES TAB -------------------------------------------------

function getNotesTabsFilePath() {
    return path.join(getCampaignsDir(), activeCampaignId, 'notes-tabs.json');
}

async function loadAndSendWordFile(filePath) {
    try {
        const { value: html } = await mammoth.convertToHtml({ path: filePath });

        if (notesWindow && !notesWindow.isDestroyed()) {
            notesWindow.webContents.send('init-notes-html', {
                html: html,
                savedSeason: savedSeason,
                savedSession: savedSession
            });
        }
    } catch (err) {
        console.log('Retrying to read file...');
    }
}

async function startWatchingFile(filePath) {
    if (fileWatcher) fileWatcher.close();

    fileWatcher = fs.watch(filePath, (eventType) => {
        if (reloadTimeout) clearTimeout(reloadTimeout);
        reloadTimeout = setTimeout(() => {
            console.log("Updated Word file! Reloading notes...");
            loadAndSendWordFile(filePath);
        }, 400);
    });
}

// ---------------------------------------- IPC NOTES -------------------------------------------------
ipcMain.on('open-notes-window', () => {
    layout = getLayoutMetrics();
    if (!notesWindow || notesWindow.isDestroyed()) {
        notesWindow = new BrowserWindow({
            x: layout.notes.x,
            y: layout.notes.y,
            width: layout.notes.width,
            height: layout.notes.height,
            title: "GM's Notes",
            webPreferences: { nodeIntegration: true, contextIsolation: false }
        });
        notesWindow.loadFile(getRendererPath('notes.html'));
        notesWindow.on('closed', () => { notesWindow = null; });
    } else {
        if (notesWindow.isMinimized()) notesWindow.restore();
        notesWindow.focus();
    }
});

ipcMain.handle('pick-and-read-word', async () => {
    const result = await dialog.showOpenDialog(notesWindow || mainWindow, {
        title: "Select a Word document...",
        filters: [{ name: "Word Document", extensions: ['docx']}],
        properties: ['openFile']
    });

    if(result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];

    try {
        const { value: html } = await mammoth.convertToHtml({ path: filePath });
        return { filePath, fileName: path.basename(filePath, '.docx'), html };
    } catch (err) {
        return {error: 'ERROR: Word file not found.'};
    }
});

//reading a word file opened yet
ipcMain.handle('read-word-file', async (event, filePath) => {
    if( !filePath || !fs.existsSync(filePath)) return null;

    try {
        const { value: html } = await mammoth.convertToHtml({ path: filePath });
        return { filePath, fileName: path.basename(filePath, '.docx'), html };
    } catch {
        return null;
    }
});

//opening in word the file selected
ipcMain.on('open-in-word', (event, filePath) => {
    const target = filePath || currentFilePath;
    if(target) shell.openPath(target);
});

//opening all tabs for campaign
ipcMain.handle('get-notes-tabs', () => {
    if(!activeCampaignId) return null;
    const p = getNotesTabsFilePath();
    if(!fs.existsSync(p)) return null;
    try {
        return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch {
        return null;
    }
});

//saving tabs for campaign
ipcMain.on('save-notes-tabs', (event, data) => {
    if(!activeCampaignId) return;
    try {
        fs.writeFileSync(getNotesTabsFilePath(), JSON.stringify(data, null, 2), 'utf-8');
    } catch(err) {
        console.error("ERROR: ", err);
    }
});

ipcMain.on('save-notes-selection', (event, selection) => {
    if (selection) {
        savedSeason = selection.season;
        savedSession = selection.session;
    }
});

// ---------------------------------------- MANAGE MANUALS FOLDER -------------------------------------------------

function sendManualsList(folderPath) {
    if (!folderPath || !fs.existsSync(folderPath)) return;

    try {
        const files = fs.readdirSync(folderPath);
        const pdfFiles = files.filter(file => file.toLowerCase().endsWith('.pdf'));

        if(manualsWindow && !manualsWindow.isDestroyed()) {
            manualsWindow.webContents.send('init-manuals-list', {
                folderPath: folderPath,
                files: pdfFiles
            });
        }
    } catch (err) {
        console.error("ERROR: manuals directory not found: ", err);
    }
}

async function pickManualsFolder() {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: "Select the manuals directory",
        properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) return false;
    currentDirectoryPath = result.filePaths[0];
    return true;
}

function createOrFocusManualsWindow () {
    layout = getLayoutMetrics();

    if (!manualsWindow || manualsWindow.isDestroyed()) {
        manualsWindow = new BrowserWindow({ //making the manuals window
            x: layout.manuals.x,
            y: layout.manuals.y,
            width: layout.manuals.width,
            height: layout.manuals.height,
            title: "Manuals",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        manualsWindow.loadFile(getRendererPath('manuals.html'));
    } else {
        manualsWindow.focus();
        sendManualsList(currentDirectoryPath);
    }
}

// ---------------------------------------- IPC MANUALS -------------------------------------------------

ipcMain.on('open-manuals-dialog', async () => { //asking to the user to select a directory
    if (!currentDirectoryPath) {
        const picked = await pickManualsFolder();
        if (!picked) return;
    }
    createOrFocusManualsWindow();
});

ipcMain.on('change-manuals-folder', async () => {
    const picked = await pickManualsFolder();
    if (picked) {
        sendManualsList(currentDirectoryPath);
    }
});

ipcMain.on('manuals-window-ready', () => {  //when window is ready
    if (currentDirectoryPath) {
        sendManualsList(currentDirectoryPath);
    }
});

ipcMain.on('open-pdf-file', (event, fileName) => {
    if(currentDirectoryPath && fileName) {
        const fullPdfPath = path.join(currentDirectoryPath, fileName);  //making the path of the pdf file
        shell.openPath(fullPdfPath);
    }
})

// ---------------------------------------- MANAGING BOOKMARKS -------------------------------------------------

let pdfViewerWindow = null;

function loadBookmarks () { // loading saved bookmarks
    const bmPath = getBookmarksFilePath();
    if(!fs.existsSync(bmPath)) return {};
    try {
        return JSON.parse(fs.readFileSync(bmPath, 'utf-8'));
    } catch (err) {
        return {};
    }
}

function saveBookMarks (data) { //adding bookmarks to the saved file
    fs.writeFileSync(getBookmarksFilePath(), JSON.stringify(data, null, 2), 'utf-8');
}

// ---------------------------------------- IPC VIEWER -------------------------------------------------

ipcMain.on('open-pdf-viewer', (event, { filePath, page }) => {

    layout = getLayoutMetrics();

    const targetPage = page || 1;

    pendingPdfToLoad = { filePath: filePath, page: targetPage};

    if (!pdfViewerWindow || pdfViewerWindow.isDestroyed()) {
        pdfViewerWindow = new BrowserWindow({
            x: layout.pdfViewer.x,
            y: layout.pdfViewer.y,
            alwaysOnTop: true,
            width: layout.pdfViewer.width,
            height: layout.pdfViewer.height,
            title:"PDF Viewer",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        pdfViewerWindow.loadFile(getRendererPath('pdf-viewer.html'));

    } else {
        pdfViewerWindow.focus();
        pdfViewerWindow.webContents.send('load-pdf', {filePath: filePath, page: targetPage});
    }
});

ipcMain.on('pdf-viewer-ready', () => {
    if (pendingPdfToLoad && pdfViewerWindow && !pdfViewerWindow.isDestroyed()) {
        pdfViewerWindow.webContents.send('load-pdf', pendingPdfToLoad);
        pendingPdfToLoad = null;
    }
});

ipcMain.handle('get-bookmarks', (event, filePath) => {
    const all = loadBookmarks();
    return all[filePath] || [];
});

ipcMain.handle('add-bookmark', (event, {filePath, name, page}) => { //adding a bookmark and signalizing it to the window to refresh
    const all = loadBookmarks();
    if(!all[filePath]) all[filePath] = [];
    all[filePath].push({id: Date.now().toString(), name, page});
    all[filePath].sort((a, b) => a.page - b.page);
    saveBookMarks(all);
    const update = all[filePath];

    if (manualsWindow && !manualsWindow.isDestroyed() && event.sender !== manualsWindow.webContents)
        manualsWindow.webContents.send('bookmarks-update', { filePath, bookmarks: update});
    if (pdfViewerWindow && !pdfViewerWindow.isDestroyed() && event.sender !== pdfViewerWindow.webContents)
        pdfViewerWindow.webContents.send('bookmarks-update', { filePath, bookmarks: update});

    return update;
});

ipcMain.handle('delete-bookmark', (event, { filePath, id}) =>  {    //delting a bookmark and signalizing it to the window to refresh
    const all = loadBookmarks();
    if (all[filePath]) {
        all[filePath] = all[filePath].filter(b => b.id !== id);
    }
    saveBookMarks(all);
    const update = all[filePath] || [];

    if (manualsWindow && !manualsWindow.isDestroyed() && event.sender !== manualsWindow.webContents)
        manualsWindow.webContents.send('bookmarks-update', { filePath, bookmarks: update});
    if (pdfViewerWindow && !pdfViewerWindow.isDestroyed() && event.sender !== pdfViewerWindow.webContents)
        pdfViewerWindow.webContents.send('bookmarks-update', { filePath, bookmarks: update});

    return update;
});

//----------------------------------------------- PLAYERS SCREEN ------------------------------------------

function sendPlayerState() {
    const state = { 
        bgPath: currentBgImage, 
        fgImages: currentFgImages,
        blackout: isBlackoutActive,
        initiativeData: currentInitiativeData,
        isPlayerScreenOpen: !!(playerWindow && !playerWindow.isDestroyed())
    };

    if(playerWindow && !playerWindow.isDestroyed()) {
        playerWindow.webContents.send('update-player-view', state);
    }

    if(mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sync-preview', state);
    }

    if(playerControllerWindow && !playerControllerWindow.isDestroyed()) {
        playerControllerWindow.webContents.send('sync-preview', state);
    }
}

function createOrFocusPlayerWindow() {

    if (!playerWindow || playerWindow.isDestroyed()) {
        const { screen } = require('electron');
        const displays = screen.getAllDisplays();

        let targetDisplay = null;

        //if there's a second monitor, open the window there
        if (displays.length > 1) {
            targetDisplay = displays[1];
        } else {
            console.error("ERROR: you must to connect a second screen.");
            return;
        }

        playerWindow = new BrowserWindow({
            x: targetDisplay.bounds.x,
            y: targetDisplay.bounds.y,
            fullscreen: true,
            frame: false,
            alwaysOnTop: false,
            width: targetDisplay.bounds.width,
            height: targetDisplay.bounds.height,
            title: "Players' screen",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        playerWindow.loadFile(getRendererPath('player-screen.html'));

        playerWindow.on('closed', () => {
            playerWindow = null;
            sendPlayerState();
        });

    } else {
        if (playerWindow.isMinimized()) playerWindow.restore();
        playerWindow.focus();
    }
}

//------------------------------------------IPC SECOND SCREEN-------------------------------------------

ipcMain.on('toggle-player-screen', () => {
    if(!playerWindow || playerWindow.isDestroyed())
        createOrFocusPlayerWindow();
    else
        playerWindow.close();
});

ipcMain.on('player-window-ready', () => {
    sendPlayerState();
});

ipcMain.on('toggle-player-fullscreen', () => {
    if (playerWindow && !playerWindow.isDestroyed()) {
        playerWindow.setFullScreen(!playerWindow.isFullScreen());
    }
});

ipcMain.on('toggle-blackout', (event, active) => {
    isBlackoutActive = active;
    sendPlayerState();
});

//adding a new window in players' screen
ipcMain.on('set-player-foreground', (event, filePath) => {
    const count = currentFgImages.length;
    const offset = count === 0 ? 0 : ((count%4)-1.5) * 0.08;

    currentFgImages.push({
        id: 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        path: filePath,
        normX: offset,
        normY: count === 0 ? 0 : ((count%3) - 1) *0.05,
        scale: count === 0 ? 1 : 0.75
    });

    //if the window si not opened, open it
    if(!playerWindow || playerWindow.isDestroyed()) {
        createOrFocusPlayerWindow();
    }
    sendPlayerState();
});

//updating transforms to single images
ipcMain.on('update-fg-image-transform', (event, {id, normX, normY, scale}) => {
    const img = currentFgImages.find(i => i.id === id);
    if (img) {
        img.normX = normX;
        img.normY = normY;
        img.scale = scale;

        if(playerWindow && !playerWindow.isDestroyed()) {
            playerWindow.webContents.send('apply-fg-transforms', currentFgImages);
        }
        if(mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('apply-fg-transforms', currentFgImages);
        }
    }
});

//put in front of other images the clicked one
ipcMain.on('bring-fg-to-front', (event, id) => {
    const idx = currentFgImages.findIndex(i => i.id === id);
    if(idx >= 0 && idx < currentFgImages.length - 1) {
        const [item] = currentFgImages.splice(idx, 1);
        currentFgImages.push(item);
        sendPlayerState();
    } 
});

//removing one image
ipcMain.on('remove-player-fg-image', (event, id) => {
    currentFgImages = currentFgImages.filter(img => img.id !== id);
    sendPlayerState();
});

//removing all images
ipcMain.on('clear-player-foreground', () => {
    currentFgImages = [];
    sendPlayerState();
});

//setting a specific background image for second screen
ipcMain.on('set-player-background', (event, filePath) => {
    currentBgImage = filePath || null;
    sendPlayerState();
});

//choosing a new background for second screen
ipcMain.on('pick-player-background', async () => {
    const result = await dialog.showOpenDialog(playerControllerWindow || mainWindow, {
        title: "Choose the new background.",
        defaultPath: currentBackgroundsFolderPath || undefined,
        filters: [{ name: "Pictures", extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp']}],
        properties: ['openFile']
    });

    if(!result.canceled && result.filePaths.length > 0) {
        currentBgImage = result.filePaths[0];
        sendPlayerState();
    }
});

//syncronizing transforms of windows
ipcMain.on('sync-view-transform', (event, transformData) => {
    currentViewTransform = transformData;
    if(playerWindow && !playerWindow.isDestroyed()) {
        playerWindow.webContents.send('apply-player-transform', transformData);
    }
});

ipcMain.on('main-window-ready', () => {
    sendPlayerState();
});

//resizing main window
ipcMain.on('resize-main-window', (event, contentHeight) => {
    if(!mainWindow || mainWindow.isDestroyed()) return;

    const maxHeight = screen.getPrimaryDisplay().workArea.height - 40;
    const targetHeight = Math.min(Math.max(Math.ceil(contentHeight), 70), maxHeight);
    const [currentWidth] = mainWindow.getContentSize();

    mainWindow.setContentSize(currentWidth, targetHeight);
})
//-----------------------------------------MANAGING INITIATIVE---------------------------------------------------

function openInitiativeWindow() {
    layout = getLayoutMetrics();

    if(!initiativeWindow || initiativeWindow.isDestroyed()) {
        initiativeWindow = new BrowserWindow ({
            x: layout.initiative.x,
            y: layout.initiative.y,
            width: layout.initiative.width,
            height: layout.initiative.height,
            resizable: true,
            alwaysOnTop: true,
            title: "Initiative Tracker",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        initiativeWindow.loadFile(getRendererPath('initiative.html'));

        initiativeWindow.on('closed', () => {
            initiativeWindow = null;
        });
    } else {
        if (initiativeWindow.isMinimized()) initiativeWindow.restore();
        initiativeWindow.focus();
    }
}

//---------------------------------------IPC INITIATIVE--------------------------------------------------------------------
ipcMain.on('open-initiative-window', () => {
    openInitiativeWindow();
});

ipcMain.handle('get-initiative', () => {
    return currentInitiativeData;
});

ipcMain.on('save-initiative', (event, data) => {
    currentInitiativeData = data;

    try {
        fs.writeFileSync(getInitiativeFilePath(), JSON.stringify(currentInitiativeData, null, 2), 'utf-8');
    }catch(err) {}

    sendPlayerState();
});

//---------------------------------------CONTROLLER WINDOW------------------------------------------------------------------
function openPlayerController () {
    layout = getLayoutMetrics();

    if(!playerControllerWindow || playerControllerWindow.isDestroyed()) {
        playerControllerWindow = new BrowserWindow({
            x: layout.controller.x,
            y: layout.controller.y,
            width: layout.controller.width,
            height: layout.controller.height,
            title: "Players' Screen - DM Vision",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        playerControllerWindow.loadFile(getRendererPath('player-controller.html'));

        playerControllerWindow.on('closed', () => {
            playerControllerWindow = null;
        });
    } else {
        playerControllerWindow.focus();
    }
}

//--------------------------------------------IPC CONTROLLER----------------------------------------------------------
ipcMain.on('open-player-controller', () => {
    if (playerWindow && !playerWindow.isDestroyed()) {
        openPlayerController();
        createOrFocusPlayerWindow();
    } else {
        console.warn("ERROR: second screen not aviable.");
    }
    
});

function getBackgroundImagesFromFolder(folderPath) {
    if (!folderPath || !fs.existsSync(folderPath)) return [];
    try {
        return fs.readdirSync(folderPath)
            .filter(f => IMAGE_EXTS.includes(path.extname(f).toLowerCase()))
            .map(f => ({
                name: path.basename(f, path.extname(f)),
                path: path.join(folderPath, f)
            }));
    } catch {
        return [];
    }
}

ipcMain.handle('get-backgrounds-list', () => {
    return {
        folderPath: currentBackgroundsFolderPath,
        images: getBackgroundImagesFromFolder(currentBackgroundsFolderPath),
        activeBg: currentBgImage
    };
});

ipcMain.handle('pick-backgrounds-folder', async () => {
    const result = await dialog.showOpenDialog(playerControllerWindow || mainWindow, {
        title: "Select the backgrounds folder",
        defaultPath: currentBackgroundsFolderPath || undefined,
        properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) return null;
    currentBackgroundsFolderPath = result.filePaths[0];
    return {
        folderPath: currentBackgroundsFolderPath,
        images: getBackgroundImagesFromFolder(currentBackgroundsFolderPath),
        activeBg: currentBgImage
    };
});

//-------------------------------MANAGING MUSIC---------------------------------------------
function getAudioFilesFromFolder(folderPath) {
    if(!folderPath || !fs.existsSync(folderPath)) return [];

    try{
        const files = fs.readdirSync(folderPath);
        return files
            .filter(f => AUDIO_EXTS.includes(path.extname(f).toLowerCase()))
            .map(f => ({
                name: path.basename(f, path.extname(f)),
                path: path.join(folderPath, f)
            }));
    } catch (err) {
        return [];
    }
}

//------------------------------------IPC MUSIC-----------------------------------
ipcMain.on('pick-music-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: "Select the music folder",
        properties: ['openDirectory']
    });

    if(result.canceled || result.filePaths.length === 0) return;
    currentMusicFolderPath = result.filePaths[0];

    const songs = getAudioFilesFromFolder(currentMusicFolderPath);
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('init-music-list', songs);
    }
});

ipcMain.on('request-saved-music', () => {
    if (currentMusicFolderPath && mainWindow && !mainWindow.isDestroyed()) {
        const songs = getAudioFilesFromFolder(currentMusicFolderPath);
        mainWindow.webContents.send('init-music-list', songs);
    }
});

//----------------------------------FILE EXPLORER----------------------------------------------------

function openOrFocusFileExplorer() {
    const layout = getLayoutMetrics();

    if(!fileExplorerWindow || fileExplorerWindow.isDestroyed()) {
        fileExplorerWindow = new BrowserWindow({
            x: layout.explorer.x,
            y: layout.explorer.y,
            height: layout.explorer.height,
            width: layout.explorer.width,
            resizable: true,
            title: "File Explorer",
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        fileExplorerWindow.loadFile(getRendererPath('file-explorer.html'));

        fileExplorerWindow.on('closed', () => {
            fileExplorerWindow = null;
        }); 

    } else {
        if(fileExplorerWindow.isMinimized()) fileExplorerWindow.restore();
        fileExplorerWindow.focus();
    }

}

//loading favorites paths
function loadFavorites() {
    if(!fs.existsSync(getFavoritesFilePath())) return [];

    try {
        return JSON.parse(fs.readFileSync(getFavoritesFilePath(), 'utf-8'));
    } catch (err) {
        return [];
    }
}

//-------------------------------------IPC FILE EXPLORER-------------------------------------------------

//opening explorer window
ipcMain.on('open-explorer-window', () => {
    openOrFocusFileExplorer();
});

//getting main system paths
ipcMain.handle('get-explorer-system-paths', () => {
    const home = os.homedir();
    const quickLinks = [
        { name: 'Desktop', icon: '🖥️', path: path.join(home, 'Desktop') },
        { name: 'Documents', icon: '📄', path: path.join(home, 'Documents') },
        { name: 'Pictures', icon: '🖼️', path: path.join(home, 'Pictures') },
        { name: 'Download', icon: '⬇️', path: path.join(home, 'Downloads') }
    ].filter(q => fs.existsSync(q.path));

    //finding unit disks / root mounts cross-OS
    if (process.platform === 'win32') {
        ['C:', 'D:', 'E:', 'F:', 'G:'].forEach(drive => {
            const drivePath = drive + '\\';
            if (fs.existsSync(drivePath)) {
                quickLinks.push({ name: `Drive (${drive})`, icon: '💾', path: drivePath });
            }
        });
    } else {
        quickLinks.push({ name: 'Root (/)', icon: '💾', path: '/' });
        if (process.platform === 'darwin' && fs.existsSync('/Volumes')) {
            quickLinks.push({ name: 'Volumes', icon: '💾', path: '/Volumes' });
        } else if (process.platform === 'linux') {
            if (fs.existsSync('/mnt')) quickLinks.push({ name: 'Mounts (/mnt)', icon: '💾', path: '/mnt' });
            if (fs.existsSync('/media')) quickLinks.push({ name: 'Media (/media)', icon: '💾', path: '/media' });
        }
    }

    return {
        defaultPath: fs.existsSync(currentFilesFolderPath) ? currentFilesFolderPath : home,
        quickLinks
    };
});

//opening a dir with double click
ipcMain.handle('open-explorer-dir', (event, dirPath) => {
    try {
        if (!dirPath || !fs.existsSync(dirPath)) {
            return {error: 'Path not found.'};
        }
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        const items = [];

        for(const entry of entries) {
            //jump hidden files with $ or .
            if(entry.name.startsWith('$') || entry.name === "System Volume Information") continue;

            const fullPath = path.join(dirPath, entry.name);
            const isDir = entry.isDirectory();
            const ext = isDir ? '' : path.extname(entry.name).toLowerCase();
            const isImage = !isDir && ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(ext);

            items.push({
                name: entry.name,
                path: fullPath,
                isDirectory: isDir,
                ext,
                isImage
            });
        }

        items.sort((a, b) => {
            if(a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        currentFilesFolderPath = dirPath;

        return {
            currentPath: path.resolve(dirPath),
            parentPath: path.dirname(path.resolve(dirPath)),
            items
        };

    } catch(err) {
        return { error: "ERROR: directory not found."};
    }
});

//opening a file from explorer
ipcMain.on('open-explorer-file', (event, filePath) => {
    if(!filePath || !fs.existsSync(filePath)) return;

    //if is a pdf, open it in the viewer
    if (path.extname(filePath).toLowerCase() === '.pdf') {
        const targetPage = 1;
        pendingPdfToLoad = { filePath, page: targetPage };
        if (!pdfViewerWindow || pdfViewerWindow.isDestroyed()) {
            layout = getLayoutMetrics();
            pdfViewerWindow = new BrowserWindow({
                x: layout.pdfViewer.x,
                y: layout.pdfViewer.y,
                alwaysOnTop: true,
                width: layout.pdfViewer.width,
                height: layout.pdfViewer.height,
                title: "PDF Viewer",
                webPreferences: {
                    nodeIntegration: true,
                    contextIsolation: false
                }
            });
            pdfViewerWindow.loadFile(getRendererPath('pdf-viewer.html'));
        } else {
            pdfViewerWindow.focus();
            pdfViewerWindow.webContents.send('load-pdf', { filePath, page: targetPage });
        }
    } else {
        //open file with shell
        shell.openPath(filePath);
    }
});

//getting favorites from file .json
ipcMain.handle('get-favorites', () => {
    return loadFavorites();
});

//rendering favorites
ipcMain.handle('toggle-favorites', (event, item) => {
    let favs = loadFavorites();
    const existsIndex = favs.findIndex(f => f.path === item.path);

    if(existsIndex >= 0) {
        favs.splice(existsIndex, 1);
    } else {
        favs.push(item);
    }

    try{
        fs.writeFileSync(getFavoritesFilePath(), JSON.stringify(favs, null, 2), 'utf-8');
    } catch (err) {
        console.error("ERROR: saved favorites not found: ", err);
    }

    return favs;
});

//DRAG & DROP
ipcMain.on('set-dragging-file', (event, filePath) => {
    currentlyDraggingFile = filePath;
});

ipcMain.handle('get-dragging-file', () => {
    const file = currentlyDraggingFile;
    currentlyDraggingFile = null;
    return file;
});

// ---------------------------------------- SAVE AND QUIT -------------------------------------------------

function saveAndQuit() {
    if(isQuitting) return;
    isQuitting = true;
    saveCurrentCampaignSession();
    if (fileWatcher) fileWatcher.close();
    app.quit();
}

ipcMain.on('save-and-quit', () => {
    saveAndQuit();
});