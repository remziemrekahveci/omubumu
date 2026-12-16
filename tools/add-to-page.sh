#!/bin/sh
# Yeni kategori dosyasını sayfaya ve galeriye ekler:  sh tools/add-to-page.sh <id>
id="$1"
grep -q "js/data/$id.js" index.html || sed -i "s|  <script src=\"js/images.js\"></script>|  <script src=\"js/data/$id.js\"></script>\n&|" index.html
grep -q "js/data/$id.js" tools/gallery.html || sed -i "s|<script src=\"../js/images.js\"></script>|<script src=\"../js/data/$id.js\"></script>\n&|" tools/gallery.html
