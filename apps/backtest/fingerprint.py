from pathlib import Path
import hashlib
root=Path(__file__).resolve().parent
def fingerprint():
 digest=hashlib.sha256()
 for p in sorted(root.rglob('*')):
  if not p.is_file() or '__pycache__' in p.parts or 'tests' in p.parts:continue
  digest.update(str(p.relative_to(root)).encode());digest.update(p.read_bytes())
 return digest.hexdigest()
if __name__=='__main__':print(fingerprint())
