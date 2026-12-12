import {chromium,expect} from '@playwright/test';
import {mailpitCode} from './support/mailpit-code.mjs';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:5175';
const email=`email-lifecycle-${Date.now()}@yotrip.test`;
const initial='Local-UI-Start-2026!';
const changed='Local-UI-Changed-2026!';
const reset='Local-UI-Recovered-2026!';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN'});
 await page.addInitScript(()=>localStorage.setItem('ourworld.locale','zh'));
 await page.route('**/frontend-version.json*',route=>route.abort());
 await page.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto(base);
 await page.locator('[data-tab="profile"]').click();
 const openAuth=()=>page.getByRole('button',{name:'开始我的主页',exact:true}).click();
 const openSettings=()=>page.getByRole('button',{name:'设置',exact:true}).click();
 const dialog=title=>page.getByRole('dialog',{name:title,exact:true});
 const code=async(scope,purpose)=>{
  await scope.getByRole('button',{name:'发送验证码',exact:true}).click();
  await scope.getByLabel('邮箱验证码',{exact:true}).fill(await mailpitCode(email,purpose));
 };
 const signIn=async password=>{
  await openAuth();
  const auth=dialog('欢迎来到 YoTrip');
  await auth.getByLabel('邮箱',{exact:true}).fill(email);
  await auth.getByLabel('密码',{exact:true}).fill(password);
  await auth.getByRole('button',{name:'进入我的世界',exact:true}).click();
  await expect(auth).toBeHidden();
 };
 await openAuth();
 const auth=dialog('欢迎来到 YoTrip');
 await auth.getByRole('button',{name:'还没有账号？注册'}).click();
 await auth.getByLabel('公开昵称').fill('邮箱生命周期测试');
 await auth.getByLabel('选择身份').selectOption('individual');
 await auth.getByLabel('邮箱',{exact:true}).fill(email);
 await auth.getByLabel('密码',{exact:true}).fill(initial);
 await code(auth,'Registration');
 await auth.getByRole('button',{name:'创建账号',exact:true}).click();
 await dialog('完善个人主页').getByRole('button',{name:'跳过',exact:true}).click();

 await openSettings();
 await expect(dialog('设置').getByText('已验证',{exact:true})).toBeVisible();
 await dialog('设置').getByRole('button',{name:'修改密码',exact:true}).click();
 const password=dialog('修改密码');
 await code(password,'Password reset');
 await password.getByLabel('新密码',{exact:true}).fill(changed);
 await password.getByLabel('确认新密码',{exact:true}).fill(changed);
 await password.getByRole('button',{name:'更新密码',exact:true}).click();
 await expect(page.getByRole('button',{name:'开始我的主页',exact:true})).toBeVisible();

 await openAuth();
 await auth.getByRole('button',{name:'忘记密码',exact:true}).click();
 await auth.getByLabel('邮箱',{exact:true}).fill(email);
 // The previous reset removed its challenge, so this request sends a new code.
 const requestedAt=Date.now();
 await auth.getByRole('button',{name:'发送验证码',exact:true}).click();
 await auth.getByLabel('邮箱验证码',{exact:true}).fill(await mailpitCode(email,'Password reset',{after:requestedAt}));
 await auth.getByLabel('新密码',{exact:true}).fill(reset);
 await auth.getByRole('button',{name:'更新密码',exact:true}).click();
 await expect(auth.getByText('密码已更新，请登录。',{exact:true})).toBeVisible();
 await auth.getByRole('button',{name:'关闭',exact:true}).click();

 await signIn(reset);
 await openSettings();
 await dialog('设置').getByRole('button',{name:'注销账号',exact:true}).click();
 const closure=dialog('注销账号');
 await code(closure,'Account closure');
 await expect(closure.getByRole('button',{name:'确认注销',exact:true})).toBeDisabled();
 await closure.getByRole('checkbox').check();
 await closure.getByRole('button',{name:'确认注销',exact:true}).click();
 await expect(page.getByRole('button',{name:'开始我的主页',exact:true})).toBeVisible();
 await openAuth();
 await auth.getByLabel('邮箱',{exact:true}).fill(email);
 await auth.getByLabel('密码',{exact:true}).fill(reset);
 await auth.getByRole('button',{name:'进入我的世界',exact:true}).click();
 await expect(auth.getByRole('alert')).toContainText('邮箱或密码不正确');
 console.log('PASS registration, password changes and account closure with real delivery to Mailpit');
}finally{await browser.close();}
