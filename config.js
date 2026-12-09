// アプリの版。設定の一番下に出す(iPhoneに新しい版が届いたかの確認用)。直したら上げる
export const APP_VERSION = '2026-12-10.1';

// コンテキスト日記と同じGoogle Cloudのクライアント(秘密情報ではない)。公開元が同じ naulgb7.github.io なのでそのまま使える
export const CLIENT_ID = '436391000512-neegb6o91iakqdik39o2s6uba7pcsvp9.apps.googleusercontent.com';

// このアプリが作ったファイルだけ読み書きできる権限
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';

// マイドライブ直下に作るフォルダとファイル
export const FOLDER_NAME = '買い物リスト';
export const FILE_NAME = 'list.json';
