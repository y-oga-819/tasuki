// Windows のリリースビルドで、余分なコンソールの画面が出ないようにする
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tasuki_lib::run()
}
