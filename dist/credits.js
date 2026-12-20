import {language,tr} from './language.js'

document.documentElement.lang=language
document.title=tr('Créditos','Credits')+' · Chess Academy Web'
for(const page of document.querySelectorAll('main[lang]')) page.hidden=page.lang!==language
const link=document.querySelector('a[href="./"]')
if(new URL(location.href).searchParams.has('lang')) link.href='./?lang='+language
