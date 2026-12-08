export const aitKey=v=>String(v??"").toUpperCase().replace(/[^A-Z0-9]/g,"");
export const aitDocId=v=>"multa_"+aitKey(v);
