from pathlib import Path
import json
root=Path(__file__).resolve().parents[2]
kit=root/'store-listing'
copy=json.loads((kit/'source/copy.json').read_text())
rows=[]
for code,parts in copy.items():
 d=json.loads((root/'extension/src/shared/locales'/f'{code}.json').read_text())
 metadata=json.loads((root/'extension/_locales'/code.replace('-','_')/'messages.json').read_text())
 lead=d['extensionDescription']
 text='\n\n'.join([lead,parts[0],parts[1],parts[2]+'\n'+'\n'.join(f'{i}. {v}' for i,v in enumerate(parts[3:6],1)),parts[6],d['privacyDataHeading']+'\n'+'\n'.join('• '+d[key] for key in ['privacyDataRoom','privacyDataPlayback','privacyDataUrl','privacyDataChat','privacyDataId']),d['privacyRelay'],d['privacyAnalytics'],d['privacyTitle']+': https://syncwatch-signal.strikec71.workers.dev/privacy?lang='+code,'https://github.com/strikec71/SyncWatch\nhttps://github.com/strikec71/SyncWatch/issues'])
 folder=kit/'locales'/code;folder.mkdir(parents=True,exist_ok=True)
 (folder/'description.txt').write_text(text+'\n')
 (folder/'listing.md').write_text(f'''# {code} — SyncWatch 0.12.0

Destination: Chrome developer dashboard → Store listing → language {code.replace('-', '_')}.

Name: SyncWatch (9 Unicode code points; manifest localized message).
Short description: {metadata['extensionDescription']['message']} ({len(metadata['extensionDescription']['message'])} Unicode code points; packaged metadata).
Long description: description.txt ({len(text)} Unicode code points; dashboard limit observed 16000).

Translation is machine-assisted and semantically checked against the English claim set; no independent native-editor sign-off is claimed. All locales use the same capabilities, setup sequence and access/privacy limits. Global English screenshots can serve as fallback; localized images, when present, are listed in verification.md. This file is a preparation record, not evidence of dashboard saving.
''')
 assert len(text)<16000
 rows.append(f'| {code} | {len(metadata["extensionDescription"]["message"])} | {len(text)} |')
(kit/'source/lengths.md').write_text('# Unicode code-point lengths (Python len, text excludes trailing file newline)\n\n| Locale | Short | Long |\n|---|---:|---:|\n'+'\n'.join(rows)+'\n')
print('Prepared',len(copy),'localized listings; all under observed 16000-character field limit')
