// アイテム画像を配布元から取り、install/images/ に保存する（Node.js 18 以上・追加のパッケージは不要）
// 使い方: node install/get-images.js
// 一覧は install/images.json（アイテム名 → 配布元の URL）。すでにある画像は取り直さない（--force で取り直す）
'use strict';

const fs = require('fs');
const path = require('path');

const list = require('./images.json');
const dir = path.join(__dirname, 'images');
const force = process.argv.includes('--force');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function main() {
    fs.mkdirSync(dir, { recursive: true });
    let saved = 0;
    let skipped = 0;
    const failed = [];
    for (const [item, url] of Object.entries(list)) {
        const file = path.join(dir, `${item}.png`);
        if (!force && fs.existsSync(file)) {
            skipped++;
            continue;
        }
        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const body = Buffer.from(await res.arrayBuffer());
            if (!body.subarray(0, 8).equals(PNG)) throw new Error('PNG ではありません');
            fs.writeFileSync(file, body);
            saved++;
        } catch (e) {
            failed.push(`${item}（${e.message}）`);
        }
        // 配布元に続けて負荷をかけないよう、少し間を空ける
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    console.log(`保存 ${saved}枚・取得済み ${skipped}枚・失敗 ${failed.length}枚`);
    if (failed.length) {
        console.error(`取れなかった画像: ${failed.join('、')}`);
        process.exitCode = 1;
    }
}

main();
