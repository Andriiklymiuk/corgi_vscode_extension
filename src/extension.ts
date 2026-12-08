/* eslint-disable @typescript-eslint/naming-convention */
import { registerTerminalMirror } from './terminalMirrorRegister';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { CorgiComposeCompletionProvider, CorgiJsonCompletionProvider } from './completion';
import { CorgiCrossServiceRefCompletionProvider } from './crossServiceRefCompletion';
import { validateCorgiComposeYaml, validateCorgiExamplesJson } from './validate';
import { executeCorgiCommand, installCorgiWithHomebrew, isCorgiInstalled } from './corgiCommands';
import { downloadFile } from './utils/downloadFile';
import { convertToRawUrl } from './utils/convertToRawUrl';
import { insideFolder, plainFileName } from './utils/insideFolder';
import { CorgiExample, corgiExamplesJsonPattern, customExamples, exampleProjects } from './examples/exampleProjects';
import { registerCorgiAi } from './ai';
import { corgiAgentDir, registerAgentWindow, stableWindowId } from './agentWindow';
import { registerAgentBoard } from './agentStatus';
import { registerIdeas } from './ideaPanel';

const corgiPattern = /^(.*\.)?corgi(-compose\d*)?(\.\w+)?\.(yml|yaml)$/;

async function checkCorgiInstallation() {
    const isInstalled = await isCorgiInstalled();
    // Without corgi the sidebar shows the install welcome instead.
    vscode.commands.executeCommand('setContext', 'corgiNotInstalled', !isInstalled);
}

type CommandPick = vscode.QuickPickItem & { command?: string; args?: unknown[] };

/** The ⋯ in the sidebar's title: every corgi command in one quick pick. */
async function pickCorgiCommand(): Promise<void> {
    const sep = (label: string): CommandPick => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const row = ([label, command, icon]: readonly [string, string, string]): CommandPick => ({ label: `$(${icon}) ${label}`, command });
    const example = (icon: string) => (p: CorgiExample): CommandPick => ({ label: `$(${icon}) ${p.title}`, description: p.path, command: 'corgi.runExample', args: [p] });
    const mine = customExamples(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    const items: CommandPick[] = [
        sep('Stack'),
        ...([
            ['Run', 'corgi.runFromRoot', 'debug-start'],
            ['Run, omit beforeStart', 'corgi.runOmitBeforeStartFromRoot', 'run-below'],
            ['Stop', 'corgi.stop', 'stop-circle'],
            ['Init: clone repos, create databases', 'corgi.initFromRoot', 'tools'],
            ['Pull every repo', 'corgi.pullFromRoot', 'cloud-download'],
            ['Doctor: install required services', 'corgi.doctorFromRoot', 'info'],
            ['Create a corgi-compose.yml', 'corgi.createFromRoot', 'file-code'],
            ['Fork', 'corgi.forkFromRoot', 'repo-forked'],
            ['Clean', 'corgi.cleanFromRoot', 'trash'],
        ] as const).map(row),
        sep('Databases'),
        ...([
            ['All databases', 'corgi.dbFromRoot', 'notebook'],
            ['Up', 'corgi.dbUpFromRoot', 'debug-start'],
            ['Stop', 'corgi.dbStopFromRoot', 'debug-stop'],
            ['Down: stop and remove', 'corgi.dbDownFromRoot', 'clear-all'],
            ['Seed', 'corgi.dbSeedFromRoot', 'circuit-board'],
        ] as const).map(row),
        sep('Sessions'),
        ...([
            ['New session', 'corgi.agent.new', 'add'],
            ['New session in its own worktree', 'corgi.agent.newIsolated', 'git-branch'],
            ['Open a bot', 'corgi.agent.openBot', 'hubot'],
            ['Chat rooms: write to agents with @', 'corgi.agent.rooms', 'comment'],
            ['Ask the chief about the board', 'corgi.agent.ask', 'comment-discussion'],
            ['Hidden workspaces…', 'corgi.agent.hiddenWorkspaces', 'eye-closed'],
        ] as const).map(row),
        sep('Ideas'),
        ...([
            ['New idea page from a sentence', 'corgi.idea.new', 'lightbulb'],
            ['Open an idea page beside the code', 'corgi.idea.open', 'open-preview'],
            ['Edit an idea page as markdown', 'corgi.idea.openMarkdown', 'edit'],
        ] as const).map(row),
        sep('Info'),
        ...([
            ['Docs', 'corgi.docs', 'book'],
            ['Help', 'corgi.help', 'question'],
        ] as const).map(row),
        sep('Examples'),
        ...exampleProjects.map(example('cloud-download')),
        ...(mine.length ? [sep('Your projects'), ...mine.map(example('folder'))] : []),
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: 'corgi', matchOnDescription: true });
    if (pick?.command) {
        await vscode.commands.executeCommand(pick.command, ...(pick.args ?? []));
    }
}

function registerCorgiCommands(context: vscode.ExtensionContext) {
    const specialCommands = [
        { name: 'corgi.run', cmd: 'run' },
        { name: 'corgi.runOmitBeforeStart', cmd: 'run --omit=beforeStart' },
        { name: 'corgi.init', cmd: 'init' },
        { name: 'corgi.pull', cmd: 'pull' },
        { name: 'corgi.db', cmd: 'db' },

        { name: 'corgi.create', cmd: 'create', fromRoot: false, ignoreCorgiCompose: true },
        { name: 'corgi.docs', cmd: 'docs', fromRoot: true, ignoreCorgiCompose: true },
        { name: 'corgi.help', cmd: 'help', fromRoot: true, ignoreCorgiCompose: true },

        { name: 'corgi.dbUp', cmd: 'db -u' },
        { name: 'corgi.dbDown', cmd: 'db -d' },
        { name: 'corgi.dbStop', cmd: 'db -s' },
        { name: 'corgi.dbSeed', cmd: 'db --seedAll' },
        { name: 'corgi.clean', cmd: 'clean -i all' },

        { name: 'corgi.runFromStatusBar', cmd: 'run', fromRoot: true },

        { name: 'corgi.runFromRoot', cmd: 'run', fromRoot: true },
        { name: 'corgi.runOmitBeforeStartFromRoot', cmd: 'run --omit=beforeStart', fromRoot: true },
        { name: 'corgi.pullFromRoot', cmd: 'pull', fromRoot: true },
        { name: 'corgi.initFromRoot', cmd: 'init', fromRoot: true },
        { name: 'corgi.doctorFromRoot', cmd: 'doctor', fromRoot: true },
        { name: 'corgi.createFromRoot', cmd: 'create', fromRoot: true, ignoreCorgiCompose: true },
        { name: 'corgi.forkFromRoot', cmd: 'fork', fromRoot: true },
        { name: 'corgi.dbFromRoot', cmd: 'db', fromRoot: true },
        { name: 'corgi.dbUpFromRoot', cmd: 'db -u', fromRoot: true },
        { name: 'corgi.dbDownFromRoot', cmd: 'db -d', fromRoot: true },
        { name: 'corgi.dbStopFromRoot', cmd: 'db -s', fromRoot: true },
        { name: 'corgi.dbSeedFromRoot', cmd: 'db --seedAll', fromRoot: true },
        { name: 'corgi.cleanFromRoot', cmd: 'clean -i all', fromRoot: true },
    ];

    for (const { name, cmd, fromRoot, ignoreCorgiCompose } of specialCommands) {
        const disposable = vscode.commands.registerCommand(name, async () => {
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                const document = editor.document;
                const fileName = document.fileName;
                if (corgiPattern.test(path.basename(document.fileName))) {
                    executeCorgiCommand(cmd, false, false, fileName);
                    return;
                }
            }
            executeCorgiCommand(cmd, fromRoot, ignoreCorgiCompose);
        });
        context.subscriptions.push(disposable);
    }
}

export async function activate(context: vscode.ExtensionContext) {
    const diagnostics = vscode.languages.createDiagnosticCollection('corgi');
    void checkCorgiInstallation();

    context.subscriptions.push(diagnostics);
    console.log('Congratulations, your extension "corgi" is now active!');
    const runStatusBarItem = (() => {
        const statusBarButton = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
        statusBarButton.text = "$(play) Run Corgi";
        statusBarButton.tooltip = "Run Corgi from Workspace Root";
        statusBarButton.command = 'corgi.runFromRoot';
        statusBarButton.show();
        return statusBarButton;
    })();

    const stopStatusBarItem = (() => {
        const stopButton = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
        stopButton.text = "$(debug-stop) Corgi";
        stopButton.tooltip = "Stop Corgi in Active Terminal";
        stopButton.command = 'corgi.stop';
        stopButton.show();
        return stopButton;
    })();

    registerCorgiCommands(context);
    registerCorgiAi(context);
    registerAgentWindow(context);
    registerTerminalMirror(context, corgiAgentDir());
    registerAgentBoard(context, corgiAgentDir(), stableWindowId(context));
    // Idea pages: the preview beside the code, the comment threads on idea.md, the commands.
    registerIdeas(context, corgiAgentDir());

    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (corgiPattern.test(path.basename(document.fileName))) {
                validateCorgiComposeYaml(diagnostics, document);
            }
            if (corgiExamplesJsonPattern.test(path.basename(document.fileName))) {
                validateCorgiExamplesJson(diagnostics, document);
            }
        }),
        vscode.workspace.onDidOpenTextDocument((document) => {
            if (corgiPattern.test(path.basename(document.fileName))) {
                validateCorgiComposeYaml(diagnostics, document);
            }
            if (corgiExamplesJsonPattern.test(path.basename(document.fileName))) {
                validateCorgiExamplesJson(diagnostics, document);
            }
        }),
        vscode.languages.registerCompletionItemProvider(
            { pattern: '**/*corgi-*.yml', language: 'yaml' },
            new CorgiComposeCompletionProvider(),
            '.', ':', ' '
        ),
        vscode.languages.registerCompletionItemProvider(
            { pattern: '**/*corgi-*.yml', language: 'yaml' },
            new CorgiCrossServiceRefCompletionProvider(),
            '$', '{', '.', ' '
        ),
        vscode.languages.registerCompletionItemProvider(
            { pattern: '**/*corgi*.json', language: 'json' },
            new CorgiJsonCompletionProvider(),
            '.', ':', ' '
        ),
        vscode.commands.registerCommand('corgi.commands', pickCorgiCommand),
        vscode.commands.registerCommand('corgi.reload', async () => {
            await checkCorgiInstallation();
            await vscode.commands.executeCommand('corgi.sidebar.reload');
        }),
        vscode.commands.registerCommand('corgi.cancel', async () => {
            vscode.commands.executeCommand('workbench.action.terminal.kill');
        }),
        vscode.commands.registerCommand('corgi.installWithHomebrew', async () => {
            const installed = await installCorgiWithHomebrew();
            if (installed) {
                vscode.commands.executeCommand('setContext', 'corgiNotInstalled', false);
            } else {
                vscode.window.showErrorMessage('Failed to install Corgi. Please try again or install manually with brew install andriiklymiuk/homebrew-tools/corgi');
            }
        }),
        vscode.commands.registerCommand('corgi.stop', async () => {
            const activeTerminal = vscode.window.activeTerminal;
            if (activeTerminal) {
                // Send Ctrl+C key combination
                await vscode.commands.executeCommand('workbench.action.terminal.sendSequence', {
                    text: '\u0003' // ASCII code for Ctrl+C
                });
            } else {
                vscode.window.showInformationMessage('No active terminal.');
            }
        }),
        vscode.commands.registerCommand('corgi.downloadExample', async (example: CorgiExample | any) => {
            if (example && example.args && example.args[0]) {
                example = example.args[0];
            }
            await downloadCorgiExample(example);
        }),
        vscode.commands.registerCommand('corgi.runExample', async (example: CorgiExample | any) => {
            if (example && example.args && example.args[0]) {
                example = example.args[0];
            }
            if (!example.link) {
                if (example.publicLink) {
                    vscode.env.openExternal(vscode.Uri.parse(example.publicLink));
                    return;
                }
                vscode.window.showErrorMessage('No links provided to run corgi or to show example in the web');
                return;
            }
            const go = await vscode.window.showWarningMessage(
                `Download ${example.link} into this workspace and run corgi init + corgi run on it?`,
                { modal: true, detail: 'A corgi-compose.yml can start services and run their commands. Only run examples you trust.' },
                'Download and run',
            );
            if (go !== 'Download and run') { return; }
            const downloadPath = await downloadCorgiExample(example);
            if (!downloadPath) {
                vscode.window.showErrorMessage('Example could not be downloaded. Aborting.');
                return;
            }
            await executeCorgiCommand('init', false, false, downloadPath);
            await executeCorgiCommand(`run${example.shouldSeed ? " --seed" : ""}`, false, false, downloadPath);
        }),
        vscode.commands.registerCommand('corgi.forkExample', async (example: CorgiExample | any) => {
            if (example && example.args && example.args[0]) {
                example = example.args[0];
            }
            const go = await vscode.window.showWarningMessage(
                `Download ${example.link} into this workspace and run corgi fork --all on it?`,
                { modal: true, detail: 'A corgi-compose.yml can start services and run their commands. Only run examples you trust.' },
                'Download and run',
            );
            if (go !== 'Download and run') { return; }
            const downloadPath = await downloadCorgiExample(example);
            if (!downloadPath) {
                vscode.window.showErrorMessage('Example could not be downloaded. Aborting.');
                return;
            }
            await executeCorgiCommand('fork --all', false, false, downloadPath);
        }),
        vscode.commands.registerCommand('corgi.openLink', async (example: CorgiExample | any) => {
            let url: string;
            if (example && example.args && example.args[0]) {
                url = example.args[0].publicLink;
            } else {
                url = example.publicLink;
            }
            vscode.env.openExternal(vscode.Uri.parse(url));
        }),
        runStatusBarItem,
        stopStatusBarItem
    );
}

const downloadCorgiExample = async (example: CorgiExample | any): Promise<string | null> => {
    if (!vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length === 0) {
        vscode.window.showErrorMessage('Please open a workspace before downloading.');
        return null;
    }

    const basePath = vscode.workspace.workspaceFolders[0].uri.fsPath;

    let link = example.link;

    const rawUrl = convertToRawUrl(link);
    let fileName = rawUrl.split('/').pop() || 'corgi-compose.yml';
    if (!plainFileName.test(fileName)) {
        vscode.window.showErrorMessage(`corgi: the example's file name is not plain (${fileName}). Not downloading.`);
        return null;
    }

    let folderPath = '';

    // Add path to the fileName if path property is present in example object
    if (example.path) {
        folderPath = example.path;

        // Remove ./ from the path if it exists
        if (folderPath.startsWith('./')) {
            folderPath = folderPath.slice(2);
        }

        // If the path is not just '.', prepend it to the fileName
        if (folderPath !== '.') {
            fileName = path.join(folderPath, fileName);
        }
    }

    const downloadPath = path.join(basePath, fileName);
    if (!insideFolder(basePath, downloadPath) || (folderPath && !insideFolder(basePath, path.join(basePath, folderPath)))) {
        vscode.window.showErrorMessage(`corgi: the example's path leaves the workspace (${example.path}). Not downloading.`);
        return null;
    }

    // Check if the folder exists, if not, create it
    if (folderPath) {
        const folderFullPath = path.join(basePath, folderPath);
        if (!fs.existsSync(folderFullPath)) {
            fs.mkdirSync(folderFullPath, { recursive: true });
        }
    }

    if (fs.existsSync(downloadPath)) {
        const overwrite = await vscode.window.showQuickPick(['Yes', 'No'], {
            placeHolder: `${fileName} already exists. Do you want to overwrite it?`,
        });

        if (overwrite !== 'Yes') {
            return null;
        }
    }

    try {
        await downloadFile(rawUrl, downloadPath);
        vscode.window.showInformationMessage('File downloaded successfully to ' + downloadPath);

        const mainFileDir = path.dirname(downloadPath);

        if (example.files && Array.isArray(example.files)) {
            for (const fileLink of example.files) {
                const fileRawUrl = convertToRawUrl(fileLink);
                const fileName = fileRawUrl.split('/').pop() || 'unknown_file';
                const fileDownloadPath = path.join(mainFileDir, fileName);
                if (!plainFileName.test(fileName) || !insideFolder(basePath, fileDownloadPath)) {
                    vscode.window.showErrorMessage(`corgi: ${fileLink} would land outside the workspace or has an odd name. Skipped.`);
                    continue;
                }
                try {
                    await downloadFile(fileRawUrl, fileDownloadPath);
                    vscode.window.showInformationMessage('Additional file downloaded successfully to ' + fileDownloadPath);
                } catch (fileError) {
                    console.log('File download error:', fileError);
                    vscode.window.showErrorMessage(`Failed to download additional file: ${fileLink}`);
                }
            }
        }

        return downloadPath;
    } catch (error) {
        console.log('error', error);
        vscode.window.showErrorMessage('Failed to download file.');
        return null;
    }
};
