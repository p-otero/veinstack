; Installs VeinStack for one person, without an administrator. `vstack.pack` gives it the version, the program and the
; icon. The tasks are in ~/.veinstack, and neither this nor the uninstaller touches them.

[Setup]
; vstack.update looks for this name in the list of applications of Windows.
AppId={{8C2B0E57-6F0C-4E0B-9B43-5D7E3A1C9F26}
AppName=VeinStack
AppVersion={#Version}
AppVerName=VeinStack {#Version}
AppPublisher=p-otero
AppPublisherURL=https://github.com/p-otero/veinstack
DefaultDirName={localappdata}\Programs\VeinStack
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
MinVersion=10.0.17763
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName=VeinStack
UninstallDisplayIcon={app}\vstack.exe
OutputDir={#Folder}
OutputBaseFilename=VeinStack-{#Version}-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile={#Icon}
ChangesEnvironment=yes
; A program that runs steps aside instead: closing it would cut the chats that use it.
CloseApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[CustomMessages]
english.InTerminals=The vstack command
spanish.InTerminals=El comando vstack
english.AddToPath=Add it to PATH, for terminals and agents
spanish.AddToPath=Añadirlo al PATH, para las terminales y los agentes
english.ForAgents=Agents
spanish.ForAgents=Agentes
english.LinkSkills=Link the /vstack skill into ~/.agents and ~/.claude
spanish.LinkSkills=Enlazar la skill /vstack en ~/.agents y ~/.claude
english.LinkingSkills=Linking the skill...
spanish.LinkingSkills=Enlazando la skill...
english.StartingClaude=Making the Meta thread lighter in T3 Code...
spanish.StartingClaude=Aligerando el hilo del Meta en T3 Code...
english.Working=Chats are working in T3 Code, and it starts Claude through VeinStack. Taking VeinStack away now would end what they do.%n%nTry again when they finish, or cancel and keep VeinStack.
spanish.Working=Hay chats trabajando en T3 Code, que arranca Claude a través de VeinStack. Quitar VeinStack ahora cortaría lo que están haciendo.%n%nReinténtalo cuando acaben, o cancela y VeinStack se queda.
english.InUse=Windows does not let the vstack.exe that is there change. Close VeinStack and try again.
spanish.InUse=Windows no deja cambiar el vstack.exe que ya hay. Cierra VeinStack y vuelve a intentarlo.
english.Another=There is another vstack.exe in your PATH. Terminals will use the one just installed, but an agent set up with this path keeps using the old one, which may not open your tasks:
spanish.Another=Hay otro vstack.exe en tu PATH. Las terminales usarán el que se acaba de instalar, pero un agente configurado con esta ruta seguirá usando el antiguo, que quizá no pueda abrir tus tareas:
english.StillOpen=An open window or chat still uses VeinStack, so its program stays in this folder. You can delete it once they are closed:
spanish.StillOpen=Una ventana o un chat abierto sigue usando VeinStack, así que su programa se queda en esta carpeta. Puedes borrarla cuando los cierres:

[Tasks]
Name: "path"; Description: "{cm:AddToPath}"; GroupDescription: "{cm:InTerminals}"
Name: "skills"; Description: "{cm:LinkSkills}"; GroupDescription: "{cm:ForAgents}"
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#Program}"; DestDir: "{app}"; DestName: "vstack.exe"; Flags: ignoreversion; BeforeInstall: StepAside; AfterInstall: DeleteOld
Source: "..\..\LICENSE"; DestDir: "{app}\licenses"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\THIRD-PARTY-NOTICES.md"; DestDir: "{app}\licenses"; Flags: ignoreversion

[Icons]
; Minimized is the console that opens the window, not the window.
Name: "{autoprograms}\VeinStack"; Filename: "{app}\vstack.exe"; Parameters: "app"; Flags: runminimized
Name: "{autodesktop}\VeinStack"; Filename: "{app}\vstack.exe"; Parameters: "app"; Flags: runminimized; Tasks: desktopicon

[Run]
Filename: "{app}\vstack.exe"; Parameters: "skills link"; StatusMsg: "{cm:LinkingSkills}"; Flags: runhidden; Tasks: skills
; It waits by itself for the chats that work.
Filename: "{app}\vstack.exe"; Parameters: "launcher --auto"; StatusMsg: "{cm:StartingClaude}"; Flags: runhidden
Filename: "{app}\vstack.exe"; Parameters: "app"; Description: "{cm:LaunchProgram,VeinStack}"; Flags: nowait postinstall skipifsilent runhidden

[UninstallDelete]
; The program follows the variable, not the folder Windows knows.
Type: files; Name: "{app}\vstack.old-*.exe"
Type: files; Name: "{app}\vstack.new.exe"
Type: filesandordirs; Name: "{%LOCALAPPDATA|{localappdata}}\VeinStack\files"
Type: filesandordirs; Name: "{%LOCALAPPDATA|{localappdata}}\VeinStack\fonts"
Type: files; Name: "{%LOCALAPPDATA|{localappdata}}\VeinStack\window.json"
Type: dirifempty; Name: "{%LOCALAPPDATA|{localappdata}}\VeinStack\launcher"
Type: dirifempty; Name: "{%LOCALAPPDATA|{localappdata}}\VeinStack"

[Code]
const
  Variables = 'Environment';

{ The name that vstack.update gives to a program that steps aside, and deletes once nobody runs it. }
function OldProgram: String;
begin
  Result := ExpandConstant('{app}\vstack.old-') + GetDateTimeString('yyyymmddhhnnss', #0, #0) + '.exe';
end;

procedure DeleteOld;
begin
  DelTree(ExpandConstant('{app}\vstack.old-*.exe'), False, True, False);
end;

procedure StepAside;
var
  Current: String;
begin
  Current := ExpandConstant('{app}\vstack.exe');
  if FileExists(Current) and not RenameFile(Current, OldProgram) then
    RaiseException(CustomMessage('InUse'));
end;

function SameFolder(A, B: String): Boolean;
begin
  Result := CompareText(RemoveBackslashUnlessRoot(Trim(A)), RemoveBackslashUnlessRoot(Trim(B))) = 0;
end;

{ The folders of the person's PATH but ours, as they were written. }
function OtherFolders(Path: String; var Found: Boolean): String;
var
  At: Integer;
  Folder: String;
begin
  Result := '';
  Found := False;
  while Path <> '' do begin
    At := Pos(';', Path);
    if At = 0 then At := Length(Path) + 1;
    Folder := Copy(Path, 1, At - 1);
    Delete(Path, 1, At);
    if SameFolder(Folder, ExpandConstant('{app}')) then
      Found := True
    else if Folder <> '' then begin
      if Result <> '' then Result := Result + ';';
      Result := Result + Folder;
    end;
  end;
end;

{ First, so that a vstack.exe left anywhere else does not answer in its place. }
procedure AddToPath;
var
  Path, Others: String;
  Found: Boolean;
begin
  if not RegQueryStringValue(HKCU, Variables, 'Path', Path) then Path := '';
  Others := OtherFolders(Path, Found);
  if Others <> '' then Others := ';' + Others;
  RegWriteExpandStringValue(HKCU, Variables, 'Path', ExpandConstant('{app}') + Others);
end;

{ The programs called vstack that are in other folders of the PATH. }
function OtherPrograms: String;
var
  Path, Program_, Rest: String;
  At: Integer;
  Found: Boolean;
begin
  Result := '';
  if not RegQueryStringValue(HKCU, Variables, 'Path', Path) then exit;
  Rest := OtherFolders(Path, Found) + ';';
  while Rest <> '' do begin
    At := Pos(';', Rest);
    Program_ := AddBackslash(Trim(Copy(Rest, 1, At - 1))) + 'vstack.exe';
    Delete(Rest, 1, At);
    if (Program_ <> 'vstack.exe') and (Program_ <> '\vstack.exe') and FileExists(Program_) then Result := Result + #13#10 + Program_;
  end;
end;

procedure TakeFromPath;
var
  Path, Others: String;
  Found: Boolean;
begin
  if not RegQueryStringValue(HKCU, Variables, 'Path', Path) then exit;
  Others := OtherFolders(Path, Found);
  if Found then RegWriteExpandStringValue(HKCU, Variables, 'Path', Others);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and WizardIsTaskSelected('path') then AddToPath;
  if (CurStep = ssPostInstall) and not WizardSilent and (OtherPrograms <> '') then
    MsgBox(CustomMessage('Another') + #13#10 + OtherPrograms, mbInformation, MB_OK);
end;

{ T3 Code has to start Claude by itself before the launcher goes. It ends with 3 while chats work. Without anybody to
  ask, the launcher stays where T3 Code looks for it. }
function InitializeUninstall: Boolean;
var
  Code: Integer;
  Again: Boolean;
begin
  Result := True;
  repeat
    Again := False;
    if not Exec(ExpandConstant('{app}\vstack.exe'), 'launcher off --now', '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := 0;
    Log(Format('vstack launcher off --now: %d', [Code]));
    if (Code = 3) and not UninstallSilent then begin
      Again := MsgBox(CustomMessage('Working'), mbConfirmation, MB_RETRYCANCEL) = IDRETRY;
      Result := Again;
    end;
  until not Again;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
  Installed: String;
begin
  Installed := ExpandConstant('{app}\vstack.exe');
  if CurUninstallStep = usUninstall then begin
    { While the program is there: the board it left running and the links to its skills. }
    if FileExists(Installed) then begin
      Exec(Installed, 'setup --undo', '', SW_HIDE, ewWaitUntilTerminated, Code);
      if not DeleteFile(Installed) then RenameFile(Installed, OldProgram);
    end;
    TakeFromPath;
  end;
  if (CurUninstallStep = usDone) and DirExists(ExpandConstant('{app}')) and not UninstallSilent then
    MsgBox(CustomMessage('StillOpen') + #13#10#13#10 + ExpandConstant('{app}'), mbInformation, MB_OK);
end;
