#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import os from 'os';

// 1. 定位 DSH_HOME
function findDshHome() {
    const candidates = [];
    if (process.env.DSH_HOME) candidates.push(process.env.DSH_HOME);
    candidates.push(path.join(os.homedir(), '.dsh'));

    // 尝试从 dsh 命令推断
    try {
        const dshPath = execSync('where dsh', { encoding: 'utf8' }).trim().split('\n')[0];
        const dshDir = path.dirname(dshPath);
        candidates.push(path.join(dshDir, '.dsh'));
        candidates.push(path.join(path.dirname(dshDir), '.dsh'));
    } catch {}

    const appData = process.env.APPDATA;
    if (appData) candidates.push(path.join(appData, 'DeepSeek Harness', 'dsh-home'));
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) candidates.push(path.join(localAppData, 'DeepSeek Harness', 'dsh-home'));

    const found = candidates.find(p => p && fs.existsSync(path.join(p, 'profiles')));
    if (!found) {
        console.error('❌ 未找到有效的 DSH_HOME（没有包含 profiles 目录）。');
        console.error('请先手动设置环境变量 DSH_HOME，或确保 DSH 已至少启动过一次。');
        process.exit(1);
    }
    console.log(`✅ 找到 DSH_HOME: ${found}`);
    return found;
}

// 2. 复制插件到 $DSH_HOME/plugins/dsh-purge
function installPlugin(dshHome, sourceDir) {
    const pluginDir = path.join(dshHome, 'plugins', 'dsh-purge');
    if (!fs.existsSync(pluginDir)) fs.mkdirSync(pluginDir, { recursive: true });

    const files = fs.readdirSync(sourceDir);
    for (const file of files) {
        if (file === '.git' || file === 'install.mjs') continue;
        const src = path.join(sourceDir, file);
        const dest = path.join(pluginDir, file);
        if (fs.statSync(src).isDirectory()) {
            fs.cpSync(src, dest, { recursive: true });
        } else {
            fs.copyFileSync(src, dest);
        }
    }
    console.log(`✅ 插件已复制到: ${pluginDir}`);
    return pluginDir;
}

// 3. 修改目标 profile 的 package.json
function updateProfile(dshHome) {
    const webProfile = path.join(dshHome, 'profiles', 'web', 'package.json');
    const desktopProfile = path.join(dshHome, 'profiles', 'desktop', 'package.json');
    let target = null;
    let profileName = '';

    if (fs.existsSync(webProfile)) {
        target = webProfile;
        profileName = 'web';
    } else if (fs.existsSync(desktopProfile)) {
        target = desktopProfile;
        profileName = 'desktop';
    } else {
        console.error('❌ 未找到 web 或 desktop 的 package.json，无法配置。');
        process.exit(1);
    }

    // 备份
    const backup = target + '.bak';
    if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);

    const pkg = JSON.parse(fs.readFileSync(target, 'utf8'));

    // 添加依赖
    if (!pkg.dependencies) pkg.dependencies = {};
    pkg.dependencies['dsh-purge'] = 'file:../../plugins/dsh-purge';

    // 添加到 bundles
    if (!pkg.dsh) pkg.dsh = {};
    if (!pkg.dsh.profile) pkg.dsh.profile = {};
    if (!pkg.dsh.profile.bundles) pkg.dsh.profile.bundles = [];
    if (!pkg.dsh.profile.bundles.includes('dsh-purge')) {
        pkg.dsh.profile.bundles.push('dsh-purge');
    }

    fs.writeFileSync(target, JSON.stringify(pkg, null, 2));
    console.log(`✅ 已更新 ${profileName} profile 的 package.json`);
    return path.dirname(target);
}

// 4. 在 profile 目录执行 pnpm install
function runPnpm(profileDir) {
    try {
        console.log(`📦 正在 ${profileDir} 中执行 pnpm install...`);
        execSync('pnpm install', { cwd: profileDir, stdio: 'inherit' });
        console.log('✅ pnpm install 完成');
    } catch (e) {
        console.error('❌ pnpm install 失败，请确认已安装 pnpm（或使用 DSH 自带的 Node/pnpm）。');
        process.exit(1);
    }
}

// ---- 主流程 ----
const sourceDir = path.dirname(new URL(import.meta.url).pathname);
const dshHome = findDshHome();
installPlugin(dshHome, sourceDir);
const profileDir = updateProfile(dshHome);
runPnpm(profileDir);

console.log('\n🎉 安装完成！请完全退出并重新启动 DSH。');
console.log('   如果是 Web 版，重启后新开会话，在标题旁点击“dsh-purge”卡片并选择 Apply。');
