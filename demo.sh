#!/usr/bin/env bash
# Lance le bot en MODE DEMO (faux clients, aucun Google Sheets nécessaire).
# Usage: bash demo.sh
#
# Modifie les 3 numéros ci-dessous si besoin (indicatif complet, sans + ni espaces):
#   TEST_PHONE     = ton numéro WhatsApp normal (reçoit le rappel du faux client Jean)
#   OWNER_NUMBER   = le même numéro (reçoit les alertes et tape les commandes)
#   PAIRING_PHONE  = le numéro du BOT (WhatsApp Business), celui que tu lies avec le code

DEMO=1 \
TEST_PHONE=221777432841 \
OWNER_NUMBER=221777432841 \
PAIRING_PHONE=22871610313 \
node index.js
