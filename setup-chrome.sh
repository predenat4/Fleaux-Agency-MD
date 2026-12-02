#!/usr/bin/env bash
# Installe les bibliothèques système dont Chrome a besoin (Codespaces / Ubuntu).
# Usage: bash setup-chrome.sh

sudo apt-get update

PKGS_NEW="libatspi2.0-0t64 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libxkbcommon0 libnss3 libpango-1.0-0 libcairo2 libdrm2"
PKGS_OLD="libatspi2.0-0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libatk1.0-0 libatk-bridge2.0-0 libcups2 libxkbcommon0 libnss3 libpango-1.0-0 libcairo2 libdrm2"

sudo apt-get install -y $PKGS_NEW || sudo apt-get install -y $PKGS_OLD

echo ""
echo "---- Bibliothèques encore manquantes (rien d'affiché = OK) ----"
ldd ~/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome | grep "not found"
echo "---- Fin ----"
