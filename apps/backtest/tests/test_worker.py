import asyncio, importlib.util, json, os, tempfile, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
os.environ['FUNNEST_BACKTEST_DATA']=tempfile.mkdtemp()
os.environ['MPLCONFIGDIR']='/private/tmp/funnest-native-build/backtest-cache/matplotlib'
class WorkerTests(unittest.TestCase):
    def test_routes_storage_and_pages(self):
        spec=importlib.util.spec_from_file_location('worker',ROOT/'worker.py')
        worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
        async def check():
            worker.initialize_store()
            result=await worker.request({'path':'/api/portfolios','method':'GET'})
            self.assertEqual(result['status'],200)
            self.assertIsInstance(result['body'],list)
            saved=await worker.request({'path':'/api/portfolios','method':'POST','body':json.dumps({'name':'회귀검사','payload':{'strategy_type':'buyhold'}})})
            self.assertTrue(saved['body']['ok'])
            items=(await worker.request({'path':'/api/portfolios','method':'GET'}))['body']
            self.assertEqual(items[0]['name'],'회귀검사')
            await worker.request({'path':'/api/portfolios/'+saved['body']['id'],'method':'DELETE'})
            self.assertEqual((await worker.request({'path':'/api/portfolios','method':'GET'}))['body'],[])
            for path in ['/api/../app.py','/api/portfolios/../../data','file:///etc/passwd']:
                self.assertEqual((await worker.request({'path':path}))['status'],400)
            result=await worker.request({'path':'/api/backtest/general','method':'POST','body':'{}'})
            self.assertIn('error',result['body'])
            result=await worker.request({'path':'/not-allowed','method':'GET'})
            self.assertEqual(result['status'],400)
        asyncio.run(check())
        with tempfile.TemporaryDirectory() as folder:
            worker.build_web(Path(folder))
            html=(Path(folder)/'general.html').read_text()
            self.assertIn('integration.js',html)
            self.assertIn('차트에서 복기',(Path(folder)/'integration.js').read_text())
            self.assertNotIn('https://cdn.',html)
            self.assertIn('special-raore_vr.html',html)
            self.assertIn('static/vendor/flatpickr',html)
            self.assertEqual(len(list(Path(folder).glob('special-*.html'))),6)
    def test_same_data_same_results_all_strategies(self):
        import subprocess
        completed=subprocess.run([os.sys.executable,str(ROOT/'tests/parity.py')],capture_output=True,text=True)
        self.assertEqual(completed.returncode,0,completed.stderr+completed.stdout)

class ReviewProtocolTests(unittest.TestCase):
    def test_aligned_prices_and_comparison_execution_logs(self):
        import subprocess
        completed=subprocess.run([os.sys.executable,str(ROOT/'tests/review_protocol.py')],capture_output=True,text=True)
        self.assertEqual(completed.returncode,0,completed.stderr+completed.stdout)
