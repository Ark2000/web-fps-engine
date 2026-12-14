using System;
using System.Diagnostics;
using System.IO;
using System.Drawing;
using System.Drawing.Text;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
[assembly: AssemblyTitle("回声实验室")]
[assembly: AssemblyProduct("Echo Lab")]
[assembly: AssemblyVersion("0.6.0.0")]
[assembly: AssemblyFileVersion("0.6.0.0")]

sealed class Loading : Form {
  public Loading(){
    Text = "回声实验室";
    FormBorderStyle = FormBorderStyle.None;
    StartPosition = FormStartPosition.CenterScreen;
    AutoScaleMode = AutoScaleMode.None;
    ClientSize = new Size(476,156);
    BackColor = Color.FromArgb(13,24,25);
    DoubleBuffered = true;
    Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  }
  protected override void OnPaint(PaintEventArgs e){
    Graphics g = e.Graphics;
    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
    using (Font h = new Font("Microsoft YaHei UI",22,FontStyle.Bold,GraphicsUnit.Pixel))
    using (Font sub = new Font("Consolas",13,FontStyle.Bold,GraphicsUnit.Pixel))
    using (Font code = new Font("Consolas",70,FontStyle.Bold,GraphicsUnit.Pixel))
    using (Brush dim = new SolidBrush(Color.FromArgb(147,181,171)))
    using (Brush warm = new SolidBrush(Color.FromArgb(249,177,98))) {
      g.FillRectangle(warm,0,0,4,156);
      g.DrawString("07",code,warm,21,32);
      g.DrawString("E C H O   L A B   /   D 3 D 1 2",sub,dim,145,34);
      g.DrawString("回 声 实 验 室",h,Brushes.Ivory,143,57);
      g.DrawString("正在准备场景和灯光", new Font("Microsoft YaHei UI",13,GraphicsUnit.Pixel),dim,145,103);
    }
  }
}

class Launcher {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint processId);
  // Preserve Windows argument quoting including trailing path separators.
  static string Quote(string s) {
    return "\"" + Regex.Replace(s, @"(\\*)(""|$)", m => {
      string slashes=m.Groups[1].Value;
      return slashes+slashes+(m.Groups[2].Length==0 ? "" : "\\\"");
    }) + "\"";
  }
  [STAThread]
  static int Main(string[] args){
    bool visible=Array.TrueForAll(args,a=>a!="--hidden"&&a!="--throughput"&&a!="--probe"&&a!="--help");
    bool benchmark=Array.IndexOf(args,"--benchmark")>=0;
    var log=new StringBuilder();
    try{
      SetProcessDPIAware();
      string root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"bin");
      string cmd="run.mjs "+String.Join(" ",Array.ConvertAll(args,Quote));
      var opt=new ProcessStartInfo(Path.Combine(root,"node.exe"),cmd) {
        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
        RedirectStandardOutput=true,RedirectStandardError=true,
        StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
      };
      int ready=0;
      using(Process child=new Process()){
        child.StartInfo=opt;
        DataReceivedEventHandler read=(sender,e)=>{
          if(e.Data!=null){
            if(e.Data.StartsWith("EchoLab ready"))System.Threading.Interlocked.Exchange(ref ready,1);
            lock(log){if(log.Length<65536)log.AppendLine(e.Data);}
          }
        };
        child.OutputDataReceived+=read;
        child.ErrorDataReceived+=read;
        using(Loading splash=visible?new Loading():null){
          if(visible){splash.Show();splash.Update();}
          child.Start();
          // Hand startup activation to our own SDL child when permitted.
          if(visible)AllowSetForegroundWindow((uint)child.Id);
          child.BeginOutputReadLine();child.BeginErrorReadLine();
          while(visible&&System.Threading.Interlocked.CompareExchange(ref ready,0,0)==0&&!child.WaitForExit(25))Application.DoEvents();
        }
        child.WaitForExit();
        if(child.ExitCode==0)return 0;
        if(child.ExitCode==2)return 2;
        log.AppendLine("Exit "+child.ExitCode);
      }
    }catch(Exception ex){log.AppendLine(ex.Message);}
    string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"EchoLab","07");
    string file=Path.Combine(dir,"startup.log");
    try{Directory.CreateDirectory(dir);File.WriteAllText(file,log.ToString());}catch{}
    if(visible&&!benchmark)MessageBox.Show("启动失败。详细记录已保存到\n"+file+"\n\n"+log.ToString().Substring(0,Math.Min(log.Length,660)),"回声实验室",MessageBoxButtons.OK,MessageBoxIcon.Error);
    return 1;
  }
}
